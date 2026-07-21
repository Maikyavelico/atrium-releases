using System.Diagnostics;
using System.IO;

class Program {
    static void Main() {
        string appDir = Path.GetDirectoryName(System.Reflection.Assembly.GetExecutingAssembly().Location);
        string electronPath = Path.Combine(appDir, "node_modules", "electron", "dist", "electron.exe");
        
        ProcessStartInfo psi = new ProcessStartInfo {
            FileName = electronPath,
            Arguments = ".",
            WorkingDirectory = appDir,
            CreateNoWindow = true,
            UseShellExecute = false,
            WindowStyle = ProcessWindowStyle.Hidden
        };
        
        psi.EnvironmentVariables["NODE_ENV"] = "production";
        Process.Start(psi);
    }
}
