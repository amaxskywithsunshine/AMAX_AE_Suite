using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

namespace AeFxConsoleHelper
{
    internal static class Program
    {
        private const string DefaultTitle = "FX-Console";
        private const string FallbackTitle = "AE Suite FX-Console";
        private const int DefaultWidth = 440;
        private const int DefaultHeight = 360;

        private const int GwlStyle = -16;
        private const uint WsCaption = 0x00C00000u;
        private const int DwmwaUseImmersiveDarkMode = 20;

        private const uint MonitorDefaultToNearest = 2;
        private const uint SwpNoSize = 0x0001;
        private const uint SwpNoMove = 0x0002;
        private const uint SwpNoZOrder = 0x0004;
        private const uint SwpNoActivate = 0x0010;
        private const uint SwpFrameChanged = 0x0020;
        private const uint SwpShowWindow = 0x0040;

        private const int SwHide = 0;
        private const int SwShow = 5;

        [StructLayout(LayoutKind.Sequential)]
        private struct POINT
        {
            public int X;
            public int Y;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct RECT
        {
            public int Left;
            public int Top;
            public int Right;
            public int Bottom;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct MONITORINFO
        {
            public int cbSize;
            public RECT rcMonitor;
            public RECT rcWork;
            public uint dwFlags;
        }

        private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool SetProcessDpiAwarenessContext(IntPtr dpiContext);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool SetProcessDPIAware();

        [DllImport("user32.dll")]
        private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetWindowTextLength(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

        [DllImport("user32.dll")]
        private static extern uint GetWindowThreadProcessId(IntPtr hWnd, IntPtr processId);

        [DllImport("user32.dll")]
        private static extern bool IsWindowVisible(IntPtr hWnd);

        [DllImport("user32.dll", EntryPoint = "GetWindowLong", SetLastError = true)]
        private static extern int GetWindowLong32(IntPtr hWnd, int nIndex);

        [DllImport("user32.dll", EntryPoint = "GetWindowLongPtr", SetLastError = true)]
        private static extern IntPtr GetWindowLongPtr64(IntPtr hWnd, int nIndex);

        [DllImport("user32.dll", EntryPoint = "SetWindowLong", SetLastError = true)]
        private static extern int SetWindowLong32(IntPtr hWnd, int nIndex, int dwNewLong);

        [DllImport("user32.dll", EntryPoint = "SetWindowLongPtr", SetLastError = true)]
        private static extern IntPtr SetWindowLongPtr64(IntPtr hWnd, int nIndex, IntPtr dwNewLong);

        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr hwnd, int dwAttribute, ref int pvAttribute, int cbAttribute);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool GetCursorPos(out POINT lpPoint);

        [DllImport("user32.dll")]
        private static extern IntPtr MonitorFromPoint(POINT pt, uint dwFlags);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern bool GetMonitorInfo(IntPtr hMonitor, ref MONITORINFO lpmi);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int x, int y, int cx, int cy, uint uFlags);

        [DllImport("user32.dll")]
        private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

        [DllImport("user32.dll")]
        private static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")]
        private static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);

        [DllImport("user32.dll")]
        private static extern bool BringWindowToTop(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool SetForegroundWindow(IntPtr hWnd);

        [DllImport("kernel32.dll")]
        private static extern uint GetCurrentThreadId();

        private sealed class CliOptions
        {
            public string Command = "";
            public string Title = DefaultTitle;
            public bool ExplicitTitle = false;
            public int Width = DefaultWidth;
            public int Height = DefaultHeight;
            public int OffsetX = 0;
            public int OffsetY = 0;
            public List<string> AllowedProcesses = new List<string>(new string[] { "CEPHtmlEngine", "AfterFX" });
        }

        [STAThread]
        private static int Main(string[] args)
        {
            InitDpiAwareness();

            if (args == null || args.Length == 0)
            {
                WriteJson("{\"ok\":false,\"action\":\"\",\"error\":\"Missing command\"}");
                return 1;
            }

            CliOptions opts = ParseArgs(args);
            string cmd = opts.Command;

            if (cmd == "show")
            {
                return HandleShow(opts);
            }
            if (cmd == "hide")
            {
                return HandleHide(opts);
            }
            if (cmd == "frameless")
            {
                return HandleFrameless(opts);
            }
            if (cmd == "status")
            {
                return HandleStatus(opts);
            }

            WriteJson("{\"ok\":false,\"action\":" + JsonString(cmd) + ",\"error\":" + JsonString("Unknown command: " + cmd) + "}");
            return 1;
        }

        private static void InitDpiAwareness()
        {
            try
            {
                // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 = (HANDLE)(-4)
                if (!SetProcessDpiAwarenessContext(new IntPtr(-4)))
                {
                    SetProcessDPIAware();
                }
            }
            catch
            {
                try
                {
                    SetProcessDPIAware();
                }
                catch
                {
                    // Ignore DPI awareness fallback errors on older/restricted hosts.
                }
            }
        }

        private static CliOptions ParseArgs(string[] args)
        {
            CliOptions opts = new CliOptions();
            opts.Command = (args[0] ?? "").Trim().ToLowerInvariant();

            for (int i = 1; i < args.Length; i++)
            {
                string flag = args[i];
                if (flag == "--title" && i + 1 < args.Length)
                {
                    opts.Title = args[++i] ?? DefaultTitle;
                    opts.ExplicitTitle = true;
                }
                else if (flag == "--width" && i + 1 < args.Length)
                {
                    int w;
                    if (int.TryParse(args[++i], out w) && w > 0)
                    {
                        opts.Width = w;
                    }
                }
                else if (flag == "--height" && i + 1 < args.Length)
                {
                    int h;
                    if (int.TryParse(args[++i], out h) && h > 0)
                    {
                        opts.Height = h;
                    }
                }
                else if (flag == "--offset-x" && i + 1 < args.Length)
                {
                    int dx;
                    if (int.TryParse(args[++i], out dx))
                    {
                        opts.OffsetX = dx;
                    }
                }
                else if (flag == "--offset-y" && i + 1 < args.Length)
                {
                    int dy;
                    if (int.TryParse(args[++i], out dy))
                    {
                        opts.OffsetY = dy;
                    }
                }
                else if (flag == "--process" && i + 1 < args.Length)
                {
                    string raw = args[++i] ?? "";
                    string[] parts = raw.Split(new char[] { ',' }, StringSplitOptions.RemoveEmptyEntries);
                    if (parts.Length > 0)
                    {
                        opts.AllowedProcesses.Clear();
                        for (int j = 0; j < parts.Length; j++)
                        {
                            string p = StripExeSuffix(parts[j].Trim());
                            if (p.Length > 0)
                            {
                                opts.AllowedProcesses.Add(p);
                            }
                        }
                    }
                }
            }

            return opts;
        }

        private static string StripExeSuffix(string name)
        {
            if (name.EndsWith(".exe", StringComparison.OrdinalIgnoreCase))
            {
                return name.Substring(0, name.Length - 4);
            }
            return name;
        }

        private static IntPtr FindTargetWindow(CliOptions opts)
        {
            string primaryTitle = opts.Title;
            bool allowFallback = !opts.ExplicitTitle || string.Equals(primaryTitle, DefaultTitle, StringComparison.Ordinal);

            IntPtr primaryVisible = IntPtr.Zero;
            IntPtr primaryAny = IntPtr.Zero;
            IntPtr fallbackVisible = IntPtr.Zero;
            IntPtr fallbackAny = IntPtr.Zero;

            EnumWindows(delegate(IntPtr hWnd, IntPtr lParam)
            {
                int textLen = GetWindowTextLength(hWnd);
                if (textLen <= 0)
                {
                    return true;
                }

                StringBuilder sb = new StringBuilder(textLen + 1);
                GetWindowText(hWnd, sb, sb.Capacity);
                string title = sb.ToString();

                bool isPrimary = string.Equals(title, primaryTitle, StringComparison.Ordinal);
                bool isFallback = !isPrimary && allowFallback && string.Equals(title, FallbackTitle, StringComparison.Ordinal);

                if (!isPrimary && !isFallback)
                {
                    return true;
                }

                if (!IsOwnedByAllowedProcess(hWnd, opts.AllowedProcesses))
                {
                    return true;
                }

                bool visible = IsWindowVisible(hWnd);
                if (isPrimary)
                {
                    if (visible && primaryVisible == IntPtr.Zero)
                    {
                        primaryVisible = hWnd;
                    }
                    if (primaryAny == IntPtr.Zero)
                    {
                        primaryAny = hWnd;
                    }
                }
                else if (isFallback)
                {
                    if (visible && fallbackVisible == IntPtr.Zero)
                    {
                        fallbackVisible = hWnd;
                    }
                    if (fallbackAny == IntPtr.Zero)
                    {
                        fallbackAny = hWnd;
                    }
                }

                return true;
            }, IntPtr.Zero);

            if (primaryVisible != IntPtr.Zero) return primaryVisible;
            if (primaryAny != IntPtr.Zero) return primaryAny;
            if (fallbackVisible != IntPtr.Zero) return fallbackVisible;
            return fallbackAny;
        }

        private static bool IsOwnedByAllowedProcess(IntPtr hWnd, List<string> allowedProcesses)
        {
            uint pid = 0;
            GetWindowThreadProcessId(hWnd, out pid);
            if (pid == 0)
            {
                return false;
            }

            try
            {
                using (Process proc = Process.GetProcessById((int)pid))
                {
                    string procName = StripExeSuffix(proc.ProcessName ?? "");
                    for (int i = 0; i < allowedProcesses.Count; i++)
                    {
                        if (string.Equals(procName, allowedProcesses[i], StringComparison.OrdinalIgnoreCase))
                        {
                            return true;
                        }
                    }
                }
            }
            catch
            {
                return false;
            }

            return false;
        }

        private static IntPtr GetWindowLongPtrCompat(IntPtr hWnd, int nIndex)
        {
            if (IntPtr.Size == 8)
            {
                return GetWindowLongPtr64(hWnd, nIndex);
            }
            return new IntPtr(GetWindowLong32(hWnd, nIndex));
        }

        private static IntPtr SetWindowLongPtrCompat(IntPtr hWnd, int nIndex, IntPtr dwNewLong)
        {
            if (IntPtr.Size == 8)
            {
                return SetWindowLongPtr64(hWnd, nIndex, dwNewLong);
            }
            return new IntPtr(SetWindowLong32(hWnd, nIndex, dwNewLong.ToInt32()));
        }

        private static void ApplyFramelessDarkStyle(IntPtr hWnd)
        {
            long currentStyle = GetWindowLongPtrCompat(hWnd, GwlStyle).ToInt64();
            long nextStyle = currentStyle & ~((long)WsCaption);
            if (nextStyle != currentStyle)
            {
                SetWindowLongPtrCompat(hWnd, GwlStyle, new IntPtr(nextStyle));
            }

            try
            {
                int useDarkMode = 1;
                DwmSetWindowAttribute(hWnd, DwmwaUseImmersiveDarkMode, ref useDarkMode, Marshal.SizeOf(typeof(int)));
            }
            catch
            {
                // Best-effort dark border attribute; ignore on pre-Win10-2004 or unsupported builds.
            }
        }

        private static void AcquireForegroundFocus(IntPtr targetHwnd)
        {
            IntPtr fgHwnd = GetForegroundWindow();
            uint currentThreadId = GetCurrentThreadId();
            uint fgThreadId = fgHwnd != IntPtr.Zero ? GetWindowThreadProcessId(fgHwnd, IntPtr.Zero) : 0;
            bool attached = false;

            try
            {
                if (fgThreadId != 0 && fgThreadId != currentThreadId)
                {
                    attached = AttachThreadInput(currentThreadId, fgThreadId, true);
                }
                BringWindowToTop(targetHwnd);
                SetForegroundWindow(targetHwnd);
            }
            finally
            {
                if (attached)
                {
                    AttachThreadInput(currentThreadId, fgThreadId, false);
                }
            }
        }

        private static int HandleShow(CliOptions opts)
        {
            IntPtr hwnd = FindTargetWindow(opts);
            if (hwnd == IntPtr.Zero)
            {
                WriteJson("{\"ok\":false,\"action\":\"show\",\"error\":\"Window not found\"}");
                return 1;
            }

            ApplyFramelessDarkStyle(hwnd);

            RECT winRect;
            int width = 0;
            int height = 0;
            if (GetWindowRect(hwnd, out winRect))
            {
                width = winRect.Right - winRect.Left;
                height = winRect.Bottom - winRect.Top;
            }
            if (width <= 0)
            {
                width = opts.Width > 0 ? opts.Width : DefaultWidth;
            }
            if (height <= 0)
            {
                height = opts.Height > 0 ? opts.Height : DefaultHeight;
            }

            POINT cursorPt;
            if (!GetCursorPos(out cursorPt))
            {
                cursorPt.X = 0;
                cursorPt.Y = 0;
            }

            int desiredX = cursorPt.X - (width / 2) + opts.OffsetX;
            int desiredY = cursorPt.Y - 24 + opts.OffsetY;
            int targetX = desiredX;
            int targetY = desiredY;

            IntPtr hMon = MonitorFromPoint(cursorPt, MonitorDefaultToNearest);
            if (hMon != IntPtr.Zero)
            {
                MONITORINFO mi = new MONITORINFO();
                mi.cbSize = Marshal.SizeOf(typeof(MONITORINFO));
                if (GetMonitorInfo(hMon, ref mi))
                {
                    RECT work = mi.rcWork;
                    int workWidth = work.Right - work.Left;
                    int workHeight = work.Bottom - work.Top;

                    if (width >= workWidth)
                    {
                        targetX = work.Left;
                    }
                    else
                    {
                        targetX = Math.Max(work.Left, Math.Min(desiredX, work.Right - width));
                    }

                    if (height >= workHeight)
                    {
                        targetY = work.Top;
                    }
                    else
                    {
                        targetY = Math.Max(work.Top, Math.Min(desiredY, work.Bottom - height));
                    }
                }
            }

            SetWindowPos(
                hwnd,
                IntPtr.Zero,
                targetX,
                targetY,
                0,
                0,
                SwpNoSize | SwpNoZOrder | SwpFrameChanged | SwpShowWindow
            );
            ShowWindow(hwnd, SwShow);
            AcquireForegroundFocus(hwnd);

            WriteJson(
                "{\"ok\":true,\"action\":\"show\",\"hwnd\":" + JsonString(FormatHwnd(hwnd)) +
                ",\"x\":" + targetX +
                ",\"y\":" + targetY +
                ",\"width\":" + width +
                ",\"height\":" + height +
                ",\"visible\":true}"
            );
            return 0;
        }

        private static int HandleHide(CliOptions opts)
        {
            IntPtr hwnd = FindTargetWindow(opts);
            if (hwnd == IntPtr.Zero)
            {
                WriteJson("{\"ok\":false,\"action\":\"hide\",\"error\":\"Window not found\"}");
                return 1;
            }

            ShowWindow(hwnd, SwHide);
            WriteJson("{\"ok\":true,\"action\":\"hide\",\"hwnd\":" + JsonString(FormatHwnd(hwnd)) + ",\"visible\":false}");
            return 0;
        }

        private static int HandleFrameless(CliOptions opts)
        {
            IntPtr hwnd = FindTargetWindow(opts);
            if (hwnd == IntPtr.Zero)
            {
                WriteJson("{\"ok\":false,\"action\":\"frameless\",\"error\":\"Window not found\"}");
                return 1;
            }

            ApplyFramelessDarkStyle(hwnd);
            SetWindowPos(
                hwnd,
                IntPtr.Zero,
                0,
                0,
                0,
                0,
                SwpNoMove | SwpNoSize | SwpNoZOrder | SwpNoActivate | SwpFrameChanged
            );

            WriteJson("{\"ok\":true,\"action\":\"frameless\",\"hwnd\":" + JsonString(FormatHwnd(hwnd)) + "}");
            return 0;
        }

        private static int HandleStatus(CliOptions opts)
        {
            IntPtr hwnd = FindTargetWindow(opts);
            bool found = hwnd != IntPtr.Zero;
            bool visible = found && IsWindowVisible(hwnd);

            WriteJson(
                "{\"ok\":true,\"action\":\"status\",\"found\":" + (found ? "true" : "false") +
                ",\"visible\":" + (visible ? "true" : "false") +
                ",\"hwnd\":" + (found ? JsonString(FormatHwnd(hwnd)) : "null") + "}"
            );
            return 0;
        }

        private static string FormatHwnd(IntPtr hwnd)
        {
            return "0x" + hwnd.ToInt64().ToString("x");
        }

        private static void WriteJson(string json)
        {
            Console.Out.WriteLine(json);
        }

        private static string JsonString(string value)
        {
            if (value == null)
            {
                return "null";
            }

            StringBuilder sb = new StringBuilder(value.Length + 8);
            sb.Append('"');
            for (int i = 0; i < value.Length; i++)
            {
                char ch = value[i];
                switch (ch)
                {
                    case '\\':
                        sb.Append("\\\\");
                        break;
                    case '"':
                        sb.Append("\\\"");
                        break;
                    case '\b':
                        sb.Append("\\b");
                        break;
                    case '\f':
                        sb.Append("\\f");
                        break;
                    case '\n':
                        sb.Append("\\n");
                        break;
                    case '\r':
                        sb.Append("\\r");
                        break;
                    case '\t':
                        sb.Append("\\t");
                        break;
                    default:
                        if (ch < ' ')
                        {
                            sb.Append("\\u");
                            sb.Append(((int)ch).ToString("x4"));
                        }
                        else
                        {
                            sb.Append(ch);
                        }
                        break;
                }
            }
            sb.Append('"');
            return sb.ToString();
        }
    }
}
