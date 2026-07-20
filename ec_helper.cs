using System;
using System.Runtime.InteropServices;
using System.Threading;
using System.Management;

public class ECHelper {
    // Import InpOut32 functions for 64-bit Windows (inpoutx64.dll)
    [DllImport("inpoutx64.dll", EntryPoint = "Out32")]
    public static extern void Out32(short PortAddress, short Data);

    [DllImport("inpoutx64.dll", EntryPoint = "Inp32")]
    public static extern short Inp32(short PortAddress);

    private const short EC_DATA = 0x62;
    private const short EC_SC = 0x66;

    private const byte EC_CMD_READ = 0x80;
    private const byte EC_CMD_WRITE = 0x81;

    // Registers
    private const byte REG_FAN_CONTROL = 0x2F; // HFSP
    private const byte REG_FAN_RPM_HIGH = 0x85;
    private const byte REG_FAN_RPM_LOW = 0x84;
    private const byte REG_CPU_TEMP = 0x78;

    // Wait for Input Buffer Empty (IBF = 0)
    private static bool WaitIBF() {
        int timeout = 10;
        while (timeout > 0) {
            short status = Inp32(EC_SC);
            if ((status & 0x02) == 0) {
                return true;
            }
            Thread.Sleep(1);
            timeout--;
        }
        return false;
    }

    // Wait for Output Buffer Full (OBF = 1)
    private static bool WaitOBF() {
        int timeout = 10;
        while (timeout > 0) {
            short status = Inp32(EC_SC);
            if ((status & 0x01) != 0) {
                return true;
            }
            Thread.Sleep(1);
            timeout--;
        }
        return false;
    }

    // Read a byte from Embedded Controller
    public static byte ReadEC(byte register) {
        try {
            if (!WaitIBF()) return 0;
            Out32(EC_SC, EC_CMD_READ);
            if (!WaitIBF()) return 0;
            Out32(EC_DATA, register);
            if (!WaitOBF()) return 0;
            return (byte)Inp32(EC_DATA);
        } catch {
            return 0;
        }
    }

    // Write a byte to Embedded Controller
    public static bool WriteEC(byte register, byte value) {
        try {
            if (!WaitIBF()) return false;
            Out32(EC_SC, EC_CMD_WRITE);
            if (!WaitIBF()) return false;
            Out32(EC_DATA, register);
            if (!WaitIBF()) return false;
            Out32(EC_DATA, value);
            return true;
        } catch {
            return false;
        }
    }

    // Fallback CPU Temperature via WMI
    public static int GetWmiCpuTemperature() {
        try {
            ManagementObjectSearcher searcher = new ManagementObjectSearcher(@"root\WMI", "SELECT * FROM MSAcpi_ThermalZoneTemperature");
            foreach (ManagementObject obj in searcher.Get()) {
                double tempKelvin = Convert.ToDouble(obj["CurrentTemperature"]);
                int tempCelsius = (int)((tempKelvin - 2732) / 10);
                if (tempCelsius > 0 && tempCelsius < 120) {
                    return tempCelsius;
                }
            }
        } catch {
            // If WMI fails or requires elevation that is not available
        }
        return -1;
    }

    public static string GetComputerModel() {
        try {
            ManagementObjectSearcher searcher = new ManagementObjectSearcher("SELECT Name, Version FROM Win32_ComputerSystemProduct");
            foreach (ManagementObject obj in searcher.Get()) {
                string name = obj["Name"].ToString().Trim();
                string version = obj["Version"].ToString().Trim();
                
                if (version.ToUpper().Contains("THINKPAD")) {
                    return version;
                }
                if (name.ToUpper().Contains("THINKPAD")) {
                    return name;
                }
                return version;
            }
        } catch {
        }
        return "Lenovo ThinkPad";
    }

    private static void WriteStatus(string json) {
        Console.WriteLine(json);
        Console.Out.Flush();
        try {
            System.IO.File.WriteAllText("status.json", json);
        } catch {
            // Ignore write errors (e.g. if file is locked or permission denied temporarily)
        }
    }

    public static void Main(string[] args) {
        if (args.Length >= 1 && args[0] == "--dump") {
            for (int i = 0; i < 256; i++) {
                byte val = ReadEC((byte)i);
                Console.Write(val.ToString("X2") + " ");
                if ((i + 1) % 16 == 0) Console.WriteLine();
            }
            return;
        }

        if (args.Length >= 1 && args[0] == "--once") {
            byte rawTemp = ReadEC(REG_CPU_TEMP);
            int cpuTemp = (int)rawTemp;
            if (cpuTemp <= 0 || cpuTemp > 110) {
                int wmiTemp = GetWmiCpuTemperature();
                if (wmiTemp > 0) cpuTemp = wmiTemp;
            }
            byte fanLevel = ReadEC(REG_FAN_CONTROL);
            byte rpmHigh = ReadEC(REG_FAN_RPM_HIGH);
            byte rpmLow = ReadEC(REG_FAN_RPM_LOW);
            int fanRpm = (rpmHigh << 8) | rpmLow;
            
            WriteStatus(string.Format(
                "{{\"cpuTemp\": {0}, \"fanRpm\": {1}, \"fanLevel\": {2}, \"modelName\": \"{3}\"}}",
                cpuTemp, fanRpm, fanLevel, GetComputerModel()
            ));
            return;
        }

        // Run mode check
        if (args.Length >= 2 && args[0] == "--set") {
            byte level;
            if (byte.TryParse(args[1], out level)) {
                // Ensure level is valid: 0-7, 64 (disengaged), 128 (auto)
                if (level == 0 || (level >= 1 && level <= 7) || level == 64 || level == 128) {
                    bool success = WriteEC(REG_FAN_CONTROL, level);
                    if (success) {
                        Console.WriteLine("{\"status\":\"success\",\"message\":\"Fan level set to " + level + "\"}");
                    } else {
                        Console.WriteLine("{\"status\":\"error\",\"message\":\"Failed to write to EC register.\"}");
                    }
                } else {
                    Console.WriteLine("{\"status\":\"error\",\"message\":\"Invalid fan level value. Must be 0-7, 64, or 128.\"}");
                }
            } else {
                Console.WriteLine("{\"status\":\"error\",\"message\":\"Invalid argument type.\"}");
            }
            return;
        }

        // Loop mode: output status JSON every second
        int safetyThreshold = 85; // Auto fallback to BIOS if CPU exceeds this temp
        while (true) {
            byte rawTemp = ReadEC(REG_CPU_TEMP);
            int cpuTemp = (int)rawTemp;
            
            // Fallback to WMI if EC temperature is unrealistic
            if (cpuTemp <= 0 || cpuTemp > 110) {
                int wmiTemp = GetWmiCpuTemperature();
                if (wmiTemp > 0) cpuTemp = wmiTemp;
            }

            byte fanLevel = ReadEC(REG_FAN_CONTROL);
            
            byte rpmHigh = ReadEC(REG_FAN_RPM_HIGH);
            byte rpmLow = ReadEC(REG_FAN_RPM_LOW);
            int fanRpm = (rpmHigh << 8) | rpmLow;
            
            // Handle safety mechanism
            if (cpuTemp >= safetyThreshold && fanLevel != 128) {
                // Restore BIOS control if it's currently manual and overheating
                WriteEC(REG_FAN_CONTROL, 128);
                fanLevel = 128;
            }

            WriteStatus(string.Format(
                "{{\"cpuTemp\": {0}, \"fanRpm\": {1}, \"fanLevel\": {2}, \"modelName\": \"{3}\"}}",
                cpuTemp, fanRpm, fanLevel, GetComputerModel()
            ));

            Thread.Sleep(1000);
        }
    }
}
