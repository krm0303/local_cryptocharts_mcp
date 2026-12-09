var shell = new ActiveXObject('WScript.Shell');
var files = new ActiveXObject('Scripting.FileSystemObject');
var app = files.GetParentFolderName(WScript.ScriptFullName) + '\\app';
var url = 'http://127.0.0.1:5173';
var backgroundOnly = WScript.Arguments.length > 0 && WScript.Arguments.Item(0) === '--background-only';

function chartIsReady() {
    try {
        var request = new ActiveXObject('WinHttp.WinHttpRequest.5.1');
        request.SetProxy(1);
        request.SetTimeouts(500, 500, 500, 500);
        request.Open('GET', url + '/windows-ready.txt', false);
        request.Send();
        return request.Status === 200 &&
            request.ResponseText.replace(/\s+$/, '') === 'crypto-charts-windows';
    } catch (error) {
        return false;
    }
}

try {
    shell.CurrentDirectory = app;
    if (!chartIsReady()) {
        var command = 'cmd.exe /d /c "set PATH=..\\node;%PATH%&& ..\\node\\node.exe ..\\node\\npm\\bin\\npm-cli.js run dev > windows-launch.log 2>&1"';
        shell.Run(command, 0, false);
        var deadline = new Date().getTime() + 30000;
        while (!chartIsReady()) {
            if (new Date().getTime() >= deadline) {
                throw new Error('The chart server did not start.');
            }
            WScript.Sleep(300);
        }
    }
    if (!backgroundOnly) shell.Run(url, 1, false);
} catch (error) {
    shell.Popup(error.message + '\n\nServer log: ' + app + '\\windows-launch.log',
        0, 'Crypto Charts', 16);
}
