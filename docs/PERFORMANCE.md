# Mac resource use · Mac 资源占用

**Argus AI Usage 1.5.0 (12)** · Apple M1 Pro · 10 logical cores · 32 GB · macOS 27.2.1 · arm64

The figures below come from the installed preview on one Mac, with a real local ledger and local coding activity. We took one sample per state. There were 170 roughly one-second intervals for the menu bar and 180 for the dashboard. The menu bar and notch remained enabled. The dashboard sample includes the application, its Node.js service and three dedicated WebKit helpers. The menu bar sample includes the application and the service plus a WebKit GPU helper while it remained alive.

| State | Time | Processes | CPU | Cores | Mean / peak footprint | CPU energy | Mean CPU power |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Menu bar + notch | 171.76 s | 3 → 2 | 2.30% | 0.0230 | 109.2 / 125.0 MiB | 2.894 J | 16.85 mW |
| Dashboard open | 181.56 s | 5 | 1.80% | 0.0180 | 262.4 / 362.3 MiB | 2.620 J | 14.43 mW |

The GPU helper exited during the menu bar run. Its CPU time and energy were counted up to its last observed sample. Its final fraction of a second may be missing. The two runs capture different workloads. They do not isolate the cost of any one animation. Startup, a manual refresh, an import or a different number of active tools can produce very different readings. The app keeps an edited form in memory when its window closes to protect unfinished work.

## Measurement method

A diagnostic recording tracked the WebKit process exit. For a steady process group, the [standalone sampler](../scripts/mac-performance.c) reads cumulative macOS process counters with `proc_pid_rusage` and `RUSAGE_INFO_V6`. It uses process attribution to include only the app and its own local service and WebKit processes. External tools such as the Claude and Codex clients are excluded. It rejects changes to the process group, counter resets and long sample gaps. No account data or usage records are read by the sampler.

- **CPU** is the increase in user plus system CPU time divided by measured elapsed time. 100% equals one logical core. It can exceed 100% during parallel work.
- **Memory** sums `ri_phys_footprint` for the group, averages the samples over time and reports the highest observed sum. It is an estimate of process footprint. Shorter peaks can occur between samples.
- **CPU power** uses the increase in `ri_energy_nj`, divided by elapsed seconds and by 1,000,000 to obtain milliwatts. See [Apple's XNU Recount documentation](https://github.com/apple-oss-distributions/xnu/blob/main/doc/observability/recount.md). This is an OS estimate of CPU energy attributed to these processes. It excludes display power, GPU hardware, the WindowServer and other applications. It does not measure wall power or total battery drain.

## Repeat on macOS

Use a Mac with Xcode command line tools and supported energy counters. Start one installed copy of Argus. Let the desired view settle before measuring. For the menu bar measurement, close the main window with no pending edits and let the WebKit process count stabilize. To compare like with like, use the same machine, view and activity.

```sh
tmpdir="$(mktemp -d)"
clang -O2 -Wall -Wextra scripts/mac-performance.c -o "$tmpdir/argus-perf"
"$tmpdir/argus-perf" "$(pgrep -x 'Argus AI Usage')" 180 > "$tmpdir/argus-samples.csv"
```

The average is printed to the terminal. The CSV contains elapsed time, process counts and resource totals. This developer tool relies on a macOS-specific diagnostic interface for process attribution. It exits with an error if that interface or the required energy counters are unavailable. It is separate from the distributed app.

## 中文说明

在同一台 Mac 上各取一次样本，分别采样 170 和 180 个约 1 秒的区间，使用实际账本，期间有本机编程工具活动。菜单栏和刘海均开启。主窗口关闭时合计应用、本地服务，并计入窗口关闭后短暂保留的 WebKit GPU 辅助进程，打开时再计入所属的三个 WebKit 进程。统计不包含外部 Claude 或 Codex 客户端。辅助进程退出前最后不足一秒的 CPU 能耗可能未计入。两段负载不同，不能将差值归因于单项动画。

CPU 按进程用户态和系统态时间增量除以实际经过时间计算，100% 代表占满一个逻辑核心。内存是各进程物理占用之和的时间加权平均，峰值为采样期间观测到的最大值。CPU 平均功率来自系统记录的进程 CPU 能量增量，未计入显示屏、GPU 硬件、窗口服务器或其他应用的耗电。所列毫瓦数不能代表整机电池消耗。

上方命令只读取资源计数，不读取账本或账号。切换窗口后需要等待进程稳定。编辑表单后关闭窗口时，应用会保留草稿，WebKit 可能继续占用内存。历史扫描、手动核实账号和首次加载也会改变测量结果。
