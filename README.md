# ThinkPad Fan Control Dashboard

A premium, hardware-aware desktop utility to monitor temperatures and manually control fan speeds on Lenovo ThinkPads.

![Dashboard Preview](https://raw.githubusercontent.com/username/repository/main/preview.png)

## Features
- **Intelligent Cooling (Auto / BIOS Mode):** Dynamically scales fan speed according to official Lenovo thresholds.
- **Manual Override:** Custom slider controls to set manual speed levels (Level 1 to Level 7).
- **Disengaged / Max Power Mode:** Bypasses safety speed steps to run the fan at its absolute mechanical limit.
- **Thermal History:** Real-time canvas line chart showing temperature and fan RPM trends.
- **Hardware Integration:** Communicates directly with the Embedded Controller (EC) registers.
- **Dynamic Model Detection:** Queries the system BIOS to display your exact ThinkPad model.
- **Thermal Safety Cutoff:** Automatically restores BIOS control if the CPU temperature exceeds 85°C.

## Technical Details
This application uses **Electron** for the presentation layer, and a compiled **C# background helper (`ec_helper.cs`)** to access legacy ports (`0x62`/`0x66`) and registers (`0x2F` for fan speed, `0x84/0x85` for RPM) using `inpoutx64.dll`.

## Prerequisites
Because the app communicates directly with low-level motherboard registers, Windows Security will block the port-level I/O driver unless Memory Integrity is disabled:
1. Search for **Core Isolation** in the Windows Start menu.
2. Toggle **Memory Integrity** to **Off**.
3. **Restart your computer** to apply.

## How to Install and Run
1. Clone this repository.
2. Open terminal in the directory and run:
   ```bash
   npm install
   ```
3. Launch the app:
   ```bash
   npm start
   ```
   *(Note: The app will request Administrator elevation on startup to access hardware ports).*

## License
MIT License
