// Loads the browser scripts that hold no DOM code into Node, in index.html order.
const fs = require('fs'), path = require('path'), vm = require('vm');
globalThis.window = globalThis;
['solar', 'data', 'weather', 'town', 'sim', 'missions'].forEach(f => {
    const file = path.join(__dirname, '..', 'js', f + '.js');
    vm.runInThisContext(fs.readFileSync(file, 'utf8'), { filename: file });
});
