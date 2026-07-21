const { app } = require('electron');
app.whenReady().then(() => {
    require('fs').writeFileSync('path_output2.txt', app.getPath('userData'));
    app.quit();
});
