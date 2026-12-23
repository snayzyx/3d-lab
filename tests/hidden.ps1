# Runs a command, and every window it opens, on a desktop of its own that nobody sees:
#   powershell -NoProfile -ExecutionPolicy Bypass -File tests/hidden.ps1 "node --test tests/app/boot.test.mjs"
param([Parameter(Mandatory)][string]$command)
Add-Type @"
using System; using System.ComponentModel; using System.Runtime.InteropServices;
public static class Hidden {
	[StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] struct Start { public int cb; public string a, desktop, title; public int x, y, w, h, cx, cy, fill, flags; public short show, b; public IntPtr c, stdin, stdout, stderr; }
	[StructLayout(LayoutKind.Sequential)] struct Made { public IntPtr process, thread; public int pid, tid; }
	[DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr CreateDesktop(string name, IntPtr device, IntPtr mode, int flags, uint access, IntPtr security);
	[DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool CreateProcess(string app, System.Text.StringBuilder line, IntPtr a, IntPtr b, bool inherit, uint flags, IntPtr env, string folder, ref Start start, out Made made);
	[DllImport("kernel32.dll")] static extern IntPtr GetStdHandle(int which);
	[DllImport("kernel32.dll")] static extern bool SetHandleInformation(IntPtr handle, int mask, int flags);
	[DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr handle, uint time);
	[DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr process, out int code);
	public static int Run(string line, string folder) {
		if (CreateDesktop("3d-lab-tests", IntPtr.Zero, IntPtr.Zero, 0, 0x10000000, IntPtr.Zero) == IntPtr.Zero) throw new Win32Exception();
		Start start = new Start(); start.cb = Marshal.SizeOf(start); start.desktop = "WinSta0\\3d-lab-tests"; start.flags = 0x100;
		start.stdin = GetStdHandle(-10); start.stdout = GetStdHandle(-11); start.stderr = GetStdHandle(-12);
		foreach (IntPtr handle in new[] { start.stdin, start.stdout, start.stderr }) SetHandleInformation(handle, 1, 1);
		Made made; int code;
		if (!CreateProcess(null, new System.Text.StringBuilder(line), IntPtr.Zero, IntPtr.Zero, true, 0x08000000, IntPtr.Zero, folder, ref start, out made)) throw new Win32Exception();
		WaitForSingleObject(made.process, 0xFFFFFFFF); GetExitCodeProcess(made.process, out code); return code;
	}
}
"@
exit [Hidden]::Run($command, (Get-Location).Path)
