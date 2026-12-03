// Selector nativo de Windows para elegir una carpeta o un archivo.
// Uso: selector.exe folder|file  -> escribe la ruta elegida en la salida (nada si se cancela).
// Se compila con tools\compilar-selector.bat (usa el compilador de .NET que trae Windows).
using System;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;

[ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")]
class FileOpenDialogRCW { }

[ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IFileDialog
{
    [PreserveSig] int Show(IntPtr parent);
    void SetFileTypes(uint c, IntPtr f);
    void SetFileTypeIndex(uint i);
    void GetFileTypeIndex(out uint i);
    void Advise(IntPtr p, out uint c);
    void Unadvise(uint c);
    void SetOptions(uint fos);
    void GetOptions(out uint fos);
    void SetDefaultFolder(IShellItem si);
    void SetFolder(IShellItem si);
    void GetFolder(out IShellItem si);
    void GetCurrentSelection(out IShellItem si);
    void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string n);
    void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string n);
    void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string t);
    void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string t);
    void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string l);
    void GetResult(out IShellItem si);
}

[ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IShellItem
{
    void BindToHandler(IntPtr pbc, ref Guid bhid, ref Guid riid, out IntPtr ppv);
    void GetParent(out IShellItem si);
    void GetDisplayName(uint sigdn, [MarshalAs(UnmanagedType.LPWStr)] out string name);
    void GetAttributes(uint mask, out uint attrs);
    void Compare(IShellItem si, uint hint, out int order);
}

static class Program
{
    const uint FOS_PICKFOLDERS = 0x20, FOS_FORCEFILESYSTEM = 0x40, FOS_PATHMUSTEXIST = 0x800, FOS_FILEMUSTEXIST = 0x1000;
    const uint SIGDN_FILESYSPATH = 0x80058000;

    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);

    [STAThread]
    static int Main(string[] args)
    {
        bool folder = args.Length == 0 || args[0] != "file";

        // Ventana invisible, siempre arriba, donde está el mouse: así el diálogo aparece
        // en el monitor donde hiciste clic y por delante del calendario.
        var owner = new Form
        {
            FormBorderStyle = FormBorderStyle.None, ShowInTaskbar = false, TopMost = true,
            StartPosition = FormStartPosition.Manual, Size = new Size(1, 1), Opacity = 0,
            Location = Cursor.Position,
        };
        owner.Show();
        keybd_event(0x12, 0, 0, UIntPtr.Zero); // Alt: Windows permite tomar el foco
        keybd_event(0x12, 0, 2, UIntPtr.Zero);
        SetForegroundWindow(owner.Handle);
        owner.Activate();

        var dlg = (IFileDialog)new FileOpenDialogRCW();
        uint opts;
        dlg.GetOptions(out opts);
        opts |= FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST;
        opts |= folder ? FOS_PICKFOLDERS : FOS_FILEMUSTEXIST;
        dlg.SetOptions(opts);
        dlg.SetTitle(folder ? "Adjuntar carpeta" : "Adjuntar archivo");
        dlg.SetOkButtonLabel("Adjuntar");

        int hr = dlg.Show(owner.Handle);
        if (hr == 0)
        {
            IShellItem item;
            dlg.GetResult(out item);
            string path;
            item.GetDisplayName(SIGDN_FILESYSPATH, out path);
            // Sin consola: se escriben los bytes UTF-8 directo a la salida (soporta tildes y ñ).
            byte[] bytes = new UTF8Encoding(false).GetBytes(path);
            using (var o = Console.OpenStandardOutput()) { o.Write(bytes, 0, bytes.Length); o.Flush(); }
        }
        owner.Close();
        return 0;
    }
}
