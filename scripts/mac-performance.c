// Standalone developer tool. Build on a Mac with the Xcode command line tools.
// clang -O2 -Wall -Wextra scripts/mac-performance.c -o /tmp/argus-perf
// /tmp/argus-perf "$(pgrep -x 'Argus AI Usage')" 180 > run.csv
// No credentials, application API or access to the usage database are required.
#include <dlfcn.h>
#include <errno.h>
#include <libproc.h>
#include <mach/mach_time.h>
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/resource.h>
#include <unistd.h>

#define MAX_MEMBERS 64
#define MAX_PIDS 32768

typedef struct {
    pid_t pid;
    uint64_t start;
    uint64_t cpu_ticks;
    uint64_t nanojoules;
} Member;
typedef struct {
    Member members[MAX_MEMBERS];
    int count;
    int web;
    double seconds;
    double mib;
} Sample;

static double seconds_per_tick;
static int (*responsible_pid)(int);
static int ids[MAX_PIDS];

static int ends(const char *s, const char *suffix) {
    size_t n = strlen(s), k = strlen(suffix);
    return n >= k && !strcmp(s + n - k, suffix);
}

// Match a dedicated WebKit process only if macOS attributes it to this app.
// The responsibility query is a diagnostic SPI. Don't silently omit WebKit
// when a future version of macOS no longer provides it.
static int sample(pid_t root, Sample *s) {
    int total = proc_listallpids(ids, sizeof(ids));
    if (total <= 0 || total >= MAX_PIDS) return 0;
    int shell = 0, backend = 0;
    for (int i = 0; i < total; ++i) {
        int pid = ids[i];
        if (pid < 1) continue;
        if (pid != root && responsible_pid(pid) != root) {
#ifdef ARGUS_IDLE_TEST
            // A command-line test can inherit the terminal's responsibility.
            struct proc_bsdinfo info = {0};
            if (proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &info, sizeof(info)) != sizeof(info)
                || info.pbi_ppid != (uint32_t)root) continue;
#else
            continue;
#endif
        }
        char path[PROC_PIDPATHINFO_MAXSIZE] = {0};
        if (proc_pidpath(pid, path, sizeof(path)) <= 0) return 0;
        if (pid == root) {
            if (!ends(path, "/Argus AI Usage.app/Contents/MacOS/Argus AI Usage")) return 0;
            ++shell;
        } else if (ends(path, "/Argus AI Usage.app/Contents/MacOS/node")) {
            ++backend;
        } else if (strstr(path, "/com.apple.WebKit.")) {
            ++s->web;
        } else {
            continue;
        }
        struct rusage_info_v6 info = {0};
        if (s->count >= MAX_MEMBERS || proc_pid_rusage(pid, RUSAGE_INFO_V6,
            (rusage_info_t *)&info) != 0) return 0;
        s->members[s->count++] = (Member){
            pid, info.ri_proc_start_abstime, info.ri_user_time + info.ri_system_time,
            info.ri_energy_nj
        };
        s->mib += (double)info.ri_phys_footprint / 1048576.0;
    }
    s->seconds = mach_absolute_time() * seconds_per_tick;
    return shell == 1 && backend == 1;
}

static int diff(const Sample *prev, const Sample *now, double *cpu, double *energy) {
    if (prev->count != now->count) return 0;
    for (int i = 0; i < now->count; ++i) {
        const Member *b = &now->members[i], *a = NULL;
        for (int j = 0; j < prev->count; ++j) {
            const Member *p = &prev->members[j];
            if (p->pid == b->pid && p->start == b->start) { a = p; break; }
        }
        if (!a || a->cpu_ticks > b->cpu_ticks || a->nanojoules > b->nanojoules) return 0;
        *cpu += (b->cpu_ticks - a->cpu_ticks) * seconds_per_tick;
        *energy += (double)(b->nanojoules - a->nanojoules) / 1e9;
    }
    return 1;
}

static long positive(const char *arg, long limit) {
    char *end = NULL;
    errno = 0;
    long n = strtol(arg, &end, 10);
    return errno || !*arg || *end || n < 1 || n > limit ? -1 : n;
}

int main(int argc, char **argv) {
    long pid = argc == 3 ? positive(argv[1], INT32_MAX) : -1;
    long duration = argc == 3 ? positive(argv[2], 86400) : -1;
    if (pid < 0 || duration < 1) {
        fprintf(stderr, "Usage: %s ARGUS_PID SECONDS (1..86400)\n", argv[0]);
        return 2;
    }
    mach_timebase_info_data_t tb;
    if (mach_timebase_info(&tb) != KERN_SUCCESS || !tb.denom) return 2;
    seconds_per_tick = (double)tb.numer / tb.denom / 1e9;
    responsible_pid = dlsym(RTLD_DEFAULT, "responsibility_get_pid_responsible_for_pid");
    if (!responsible_pid) {
        fprintf(stderr, "macOS process attribution is unavailable.\n");
        return 2;
    }
    Sample prev = {0};
    if (!sample((pid_t)pid, &prev)) {
        fprintf(stderr, "Cannot locate a running Argus with its local service.\n");
        return 1;
    }
    double start = prev.seconds, cpu = 0, joules = 0, area = 0, peak = prev.mib;
    printf("elapsed_s,interval_s,processes,webkit,cpu_pct_one_core,footprint_mib,cpu_mw\n");
    for (long i = 1; i <= duration; ++i) {
        // Use measured time, including scheduler delays. Never extrapolate
        // across a changed process set (window close, service restart, etc.).
        usleep(1000000);
        Sample now = {0};
        double dc = 0, dj = 0;
        if (!sample((pid_t)pid, &now) || !diff(&prev, &now, &dc, &dj)) {
            fprintf(stderr, "The process group changed. Repeat after it stabilizes.\n");
            return 1;
        }
        double dt = now.seconds - prev.seconds;
        if (!(dt > 0) || dt > 3) {
            fprintf(stderr, "Sampling gap detected. Repeat while the Mac is awake.\n");
            return 1;
        }
        cpu += dc;
        joules += dj;
        area += (prev.mib + now.mib) * 0.5 * dt;
        peak = fmax(peak, now.mib);
        printf("%.4f,%.4f,%d,%d,%.6f,%.4f,%.6f\n",
               now.seconds - start, dt, now.count, now.web, 100 * dc / dt,
               now.mib, 1000 * dj / dt);
        fflush(stdout);
        prev = now;
    }
    double elapsed = prev.seconds - start;
    fprintf(stderr, "%.2f s, %d processes, %.4f%% CPU, %.2f MiB mean / %.2f MiB peak footprint, ",
            elapsed, prev.count, 100 * cpu / elapsed, area / elapsed, peak);
    if (joules <= 0) {
        fprintf(stderr, "energy counter unavailable or below resolution.\n");
        return 3;
    }
    fprintf(stderr, "%.3f mW mean CPU power (%.5f J).\n", 1000 * joules / elapsed, joules);
    return 0;
}
