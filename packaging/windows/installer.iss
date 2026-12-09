[Setup]
AppId=CryptoChartsMVP
AppName=Crypto Charts
AppVersion={#AppVersion}
DefaultDirName={localappdata}\Programs\Crypto Charts
DisableDirPage=no
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=..\..\release\windows
OutputBaseFilename=Crypto-Charts-Setup-x64
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
UninstallDisplayName=Crypto Charts

[Files]
Source: "{#Stage}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{userdesktop}\Crypto Charts"; Filename: "{sys}\wscript.exe"; Parameters: """{app}\launch.js"""; WorkingDir: "{app}"
Name: "{userprograms}\Crypto Charts"; Filename: "{sys}\wscript.exe"; Parameters: """{app}\launch.js"""; WorkingDir: "{app}"
