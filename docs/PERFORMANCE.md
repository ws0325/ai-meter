# Mac resource use · Mac 资源占用

## 1.6.0 · Development snapshots at menu bar idle

Apple M1 Pro · 10 logical cores · 32 GB · macOS 27.2.1 · arm64 · build 20

| Elapsed | Processes | Mean CPU | Cores | Mean / peak footprint | CPU energy | Mean CPU power |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 181.84 s | 2 | 0.0419% | 0.000419 | 53.25 / 54.82 MiB | 0.11252 J | 0.619 mW |
| 121.51 s | 2 | 0.0416% | 0.000416 | 59.61 / 60.24 MiB | 0.08953 J | 0.737 mW |

We ran `bash scripts/mac-idle.sh 180` before One Reset and `bash scripts/mac-idle.sh 120` during its development, using the [menu and island test host](../mac/Tests/Idle.swift) and the 1.6.0 service. The host uses a detached menu button, a temporary profile and 1,000 synthetic logs. Sampling started after the initial scan and worker teardown. The dashboard was closed, no WebKit process appeared, and account checks, device sync and optional reset alerts were off. Other build and test work ran on the Mac. Each sample covers only the two test processes. These runs used different development snapshots and cannot isolate the cost of a particular feature. The 1.6.0 dashboard and Windows power draw remain unmeasured.

## 1.5.0 · Earlier measurements

**Argus AI Usage 1.5.0** · Apple M1 Pro · 10 logical cores · 32 GB · macOS 27.2.1 · arm64

### Menu bar at idle

The [idle test](../scripts/mac-idle.sh) uses a temporary profile with 500 synthetic Claude Code logs and 500 synthetic Codex logs. Their last write was a day earlier. There was no dashboard, active tool, open popover, linked account or device sync. The [test host](../mac/Tests/Idle.swift) used the same native menu and island code for both runs. We let the initial import and scan worker finish, then measured 360 intervals per run. The baseline used the service shipped with build 12. The second run used the service in build 13.

| Service | Time | Processes | CPU | Cores | Mean / peak footprint | CPU energy | Mean CPU power |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Build 12 | 364.97 s | 2 | 0.1588% | 0.001588 | 61.2 / 79.6 MiB | 0.7229 J | 1.981 mW |
| Build 13 | 365.08 s | 2 | 0.0574% | 0.000574 | 55.8 / 59.8 MiB | 0.1880 J | 0.515 mW |

In this comparison, mean CPU use fell by 63.8%. The new service skips redundant scans on quiet watched directories. File change notifications still trigger an early check. There was one run per version. Activity, missing file notifications, account refreshes and other hardware can change the result.

### Installed app during coding activity

The installed app used a real local ledger with the menu bar and notch enabled. Each row is one sample. The runs occurred at different times with different workloads. Only the idle comparison above used matched inputs.

| State | Time | Processes | CPU | Cores | Mean / peak footprint | CPU energy | Mean CPU power |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Dashboard open · build 13 | 181.61 s | 5 | 0.8256% | 0.008256 | 257.65 / 305.37 MiB | 0.6845 J | 3.769 mW |
| Dashboard open · build 12 | 181.56 s | 5 | 1.80% | 0.0180 | 262.4 / 362.3 MiB | 2.620 J | 14.43 mW |
| Menu bar + notch · build 12 | 171.76 s | 3 → 2 | 2.30% | 0.0230 | 109.2 / 125.0 MiB | 2.894 J | 16.85 mW |

The dashboard samples include the app, its local service and three dedicated WebKit processes. The GPU helper exited during the earlier menu bar run. Its final fraction of a second may be missing. Large initial imports, manual refreshes and unfinished forms can increase resource use.

## Measurement method

A diagnostic recording tracked the WebKit process exit. For a steady process group, the [standalone sampler](../scripts/mac-performance.c) reads cumulative macOS process counters with `proc_pid_rusage` and `RUSAGE_INFO_V6`. It uses process attribution to include only the app and its own local service and WebKit processes. External tools such as the Claude and Codex clients are excluded. It rejects changes to the process group, counter resets and long sample gaps. No account data or usage records are read by the sampler.

- **CPU** is the increase in user plus system CPU time divided by measured elapsed time. 100% equals one logical core. It can exceed 100% during parallel work.
- **Memory** sums `ri_phys_footprint` for the group, averages the samples over time and reports the highest observed sum. It is an estimate of process footprint. Shorter peaks can occur between samples.
- **CPU power** uses the increase in `ri_energy_nj`, divided by elapsed seconds and by 1,000,000 to obtain milliwatts. See [Apple's XNU Recount documentation](https://github.com/apple-oss-distributions/xnu/blob/main/doc/observability/recount.md). This is an OS estimate of CPU energy attributed to these processes. It excludes display power, GPU hardware, the WindowServer and other applications. It does not measure wall power or total battery drain.

## Repeat on macOS

To reproduce the synthetic idle run, build the app first with `npm run build`, then run `bash scripts/mac-idle.sh 360` in a logged-in graphical session. To compare a previous build, set `ARGUS_IDLE_SERVICE` to the path of its bundled `dist/server.mjs`. The script constructs the logs in a temporary folder. It never scans your personal history.

Use a Mac with Xcode command line tools and supported energy counters. Start one installed copy of Argus. Let the desired view settle before measuring. For the menu bar measurement, close the main window with no pending edits and let the WebKit process count stabilize. To compare like with like, use the same machine, view and activity.

```sh
tmpdir="$(mktemp -d)"
clang -O2 -Wall -Wextra scripts/mac-performance.c -o "$tmpdir/argus-perf"
"$tmpdir/argus-perf" "$(pgrep -x 'Argus AI Usage')" 180 > "$tmpdir/argus-samples.csv"
```

The average is printed to the terminal. The CSV contains elapsed time, process counts and resource totals. This developer tool relies on a macOS-specific diagnostic interface for process attribution. It exits with an error if that interface or the required energy counters are unavailable. It is separate from the distributed app.

## 中文说明

1.6.0 构建 20 采用独立的菜单栏和刘海测试程序，使用 1,000 份模拟日志。主窗口关闭，未接入账号、同步或重置提醒。静置 181.84 秒，两个进程平均占用单个逻辑核心的 0.0419%，内存平均 53.25 MiB，峰值 54.82 MiB，平均 CPU 功率 0.619 mW。One Reset 开发期间按同样条件复测 121.51 秒，平均 CPU 0.0416%，内存平均 59.61 MiB，峰值 60.24 MiB，平均 CPU 功率 0.737 mW。同期电脑还有构建和测试任务。两次采样的代码版本和时长不同，无法单独归因于某个功能，也不能代表主窗口打开或 Windows 上的占用。

1.5.0 的两次静置测试使用相同的原生菜单栏和刘海测试程序，分别加载构建 12、13 的本地服务。各有 500 份 Claude Code 和 500 份 Codex 模拟日志，均在一天前写入。关闭账号核实和设备同步，无活动工具，主窗口和菜单弹窗均未打开。补扫完成并等待扫描线程退出后，每版采 360 个约一秒的区间。这个固定场景下，平均 CPU 下降约 64%。

「Installed app during coding activity」记录了 1.5.0 实际使用时的样本。主窗口打开时包含应用、本地服务和三个 WebKit 进程。两版实测期间的日志写入和账号刷新情况不同，不能据此推断哪一版的主窗口更省电。旧版菜单栏采样中有一个 WebKit 辅助进程退出，最后不足一秒的能耗可能未计入。

CPU 按进程用户态和系统态时间增量除以实际经过时间计算，100% 代表占满一个逻辑核心。内存是各进程物理占用之和的时间加权平均，峰值为采样期间观测到的最大值。CPU 平均功率来自系统记录的进程 CPU 能量增量，未计入显示屏、GPU 硬件、窗口服务器或其他应用的耗电。所列毫瓦数不能代表整机电池消耗。

上方命令只读取资源计数，不读取账本或账号。切换窗口后需要等待进程稳定。编辑表单后关闭窗口时，应用会保留草稿，WebKit 可能继续占用内存。历史扫描、手动核实账号和首次加载也会改变测量结果。
