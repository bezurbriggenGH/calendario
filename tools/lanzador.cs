// Calendario.exe: abre el calendario y hace que Windows lo trate como una app propia.
//
//   Calendario.exe                      levanta el servidor (node server.js --abrir) sin ventana de consola.
//   Calendario.exe --marcar             busca la ventana del calendario y le pone identidad propia:
//                                       al anclarla a la barra de tareas, Windows ancla este .exe con su
//                                       ícono (y no Microsoft Edge, que es quien dibuja la ventana).
//   Calendario.exe --acceso-directo X   le pone la misma identidad al acceso directo X (.lnk), para que la
//                                       ventana abierta desde ahí se agrupe con el ícono anclado.
//
// Se compila con tools\compilar-lanzador.bat
using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

static class Lanzador
{
    const string APP_ID = "Calendario.Escritorio";

    [STAThread]
    static int Main(string[] args)
    {
        string dir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
        string exe = Path.Combine(dir, "Calendario.exe");
        if (args.Length > 0 && args[0] == "--marcar") return Marcar(exe);
        if (args.Length > 1 && args[0] == "--acceso-directo") return MarcarAccesoDirecto(args[1]);

        try
        {
            var psi = new ProcessStartInfo("node", "server.js --abrir")
            {
                WorkingDirectory = dir, UseShellExecute = false, CreateNoWindow = true,
            };
            Process.Start(psi);
            return 0;
        }
        catch
        {
            MessageBoxW(IntPtr.Zero, "No encontré Node.js. Instalalo desde nodejs.org y volvé a abrir el calendario.", "Calendario", 0x10);
            return 1;
        }
    }

    // ---------- Ventana ----------

    static int Marcar(string exe)
    {
        // La ventana tarda un poco en aparecer: se espera hasta 20 segundos.
        for (int i = 0; i < 80; i++)
        {
            int n = 0;
            EnumWindows((h, l) =>
            {
                if (!IsWindowVisible(h) || ClaseDe(h) != "Chrome_WidgetWin_1" || TituloDe(h) != "Calendario") return true;
                uint pid; GetWindowThreadProcessId(h, out pid);
                try { if (!Process.GetProcessById((int)pid).ProcessName.Equals("msedge", StringComparison.OrdinalIgnoreCase)) return true; }
                catch { return true; }
                if (PonerIdentidad(h, exe)) n++;
                SinBorde(h);
                return true;
            }, IntPtr.Zero);
            if (n > 0) return 0;
            Thread.Sleep(250);
        }
        return 1;
    }

    static bool PonerIdentidad(IntPtr hwnd, string exe)
    {
        Guid iid = typeof(IPropertyStore).GUID;
        IPropertyStore ps;
        if (SHGetPropertyStoreForWindow(hwnd, ref iid, out ps) != 0 || ps == null) return false;
        try
        {
            // Lo que Windows usa al anclar: comando, ícono y nombre. La identidad va al final.
            Poner(ps, 2, "\"" + exe + "\"");   // RelaunchCommand
            Poner(ps, 3, exe + ",0");           // RelaunchIconResource
            Poner(ps, 4, "Calendario");         // RelaunchDisplayNameResource
            Poner(ps, 5, APP_ID);               // ID
            return true;
        }
        finally { Marshal.ReleaseComObject(ps); }
    }

    // Windows 11 dibuja una línea de 1 px alrededor de las ventanas (azulada o del color de acento),
    // que sobre el negro del calendario se nota. Se pinta del mismo negro del fondo (#08090a):
    // "sin borde" deja a la vista una línea gris que dibuja Edge. Las esquinas redondeadas quedan.
    static void SinBorde(IntPtr hwnd)
    {
        int fondo = 0x000A0908; // COLORREF (azul, verde, rojo) de #08090a
        DwmSetWindowAttribute(hwnd, 34 /* DWMWA_BORDER_COLOR */, ref fondo, 4);
    }

    // ---------- Acceso directo ----------

    static int MarcarAccesoDirecto(string lnk)
    {
        Guid iid = typeof(IPropertyStore).GUID;
        IPropertyStore ps;
        if (SHGetPropertyStoreFromParsingName(lnk, IntPtr.Zero, 2 /* GPS_READWRITE */, ref iid, out ps) != 0 || ps == null) return 1;
        try
        {
            Poner(ps, 5, APP_ID);
            return ps.Commit() == 0 ? 0 : 1;
        }
        finally { Marshal.ReleaseComObject(ps); }
    }

    // ---------- Windows ----------

    static readonly Guid FMTID_AppUserModel = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3");

    static void Poner(IPropertyStore ps, uint pid, string valor)
    {
        var key = new PROPERTYKEY { fmtid = FMTID_AppUserModel, pid = pid };
        var pv = new PROPVARIANT { vt = 31 /* VT_LPWSTR */, p = Marshal.StringToCoTaskMemUni(valor) };
        try { ps.SetValue(ref key, ref pv); }
        finally { Marshal.FreeCoTaskMem(pv.p); }
    }

    static string ClaseDe(IntPtr h) { var sb = new StringBuilder(256); GetClassNameW(h, sb, sb.Capacity); return sb.ToString(); }
    static string TituloDe(IntPtr h) { var sb = new StringBuilder(256); GetWindowTextW(h, sb, sb.Capacity); return sb.ToString(); }

    [StructLayout(LayoutKind.Sequential)] struct PROPERTYKEY { public Guid fmtid; public uint pid; }
    [StructLayout(LayoutKind.Sequential)] struct PROPVARIANT { public ushort vt; ushort r1, r2, r3; public IntPtr p; IntPtr p2; }

    [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IPropertyStore
    {
        [PreserveSig] int GetCount(out uint c);
        [PreserveSig] int GetAt(uint i, out PROPERTYKEY k);
        [PreserveSig] int GetValue(ref PROPERTYKEY k, out PROPVARIANT v);
        [PreserveSig] int SetValue(ref PROPERTYKEY k, ref PROPVARIANT v);
        [PreserveSig] int Commit();
    }

    delegate bool EnumProc(IntPtr h, IntPtr l);
    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassNameW(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowTextW(IntPtr h, StringBuilder s, int n);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int MessageBoxW(IntPtr h, string t, string c, uint f);
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr h, int attr, ref int value, int size);
    [DllImport("shell32.dll")] static extern int SHGetPropertyStoreForWindow(IntPtr h, ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out IPropertyStore ps);
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    static extern int SHGetPropertyStoreFromParsingName(string path, IntPtr bc, int flags, ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out IPropertyStore ps);
}
