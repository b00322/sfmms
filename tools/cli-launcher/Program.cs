using System;
using System.Diagnostics;
using System.IO;
using System.Text;

internal static class Program
{
    private static string Quote(string argument)
    {
        var result = new StringBuilder().Append('"');
        int slashes = 0;
        foreach (char character in argument)
        {
            if (character == '\\')
            {
                slashes++;
                continue;
            }
            result.Append('\\', character == '"' ? slashes * 2 + 1 : slashes);
            result.Append(character);
            slashes = 0;
        }
        return result.Append('\\', slashes * 2).Append('"').ToString();
    }

    private static int Main(string[] args)
    {
        try
        {
            string baseDir = AppDomain.CurrentDomain.BaseDirectory;
            string electron = Path.Combine(baseDir, "SFM Mission Studio.exe");
            string cli = Path.Combine(baseDir, @"resources\app\dist-cli\sfmms.cjs");
            foreach (string file in new[] { electron, cli })
            {
                if (!File.Exists(file))
                    throw new FileNotFoundException("发行包缺少文件，请完整解压 ZIP：" + file);
            }

            bool showUsage = args.Length == 0;
            var command = new StringBuilder(Quote(cli));
            foreach (string argument in showUsage ? new[] { "--help" } : args)
                command.Append(' ').Append(Quote(argument));

            var start = new ProcessStartInfo(electron, command.ToString());
            start.UseShellExecute = false;
            start.EnvironmentVariables["ELECTRON_RUN_AS_NODE"] = "1";
            // The child shares the console and receives Ctrl+C independently.
            Console.CancelKeyPress += (sender, eventArgs) => eventArgs.Cancel = true;
            using (Process child = Process.Start(start))
            {
                child.WaitForExit();
                return showUsage ? 1 : child.ExitCode;
            }
        }
        catch (Exception error)
        {
            byte[] message = Encoding.UTF8.GetBytes("sfmms：" + error.Message + Environment.NewLine);
            Stream stderr = Console.OpenStandardError();
            stderr.Write(message, 0, message.Length);
            stderr.Flush();
            return 1;
        }
    }
}
