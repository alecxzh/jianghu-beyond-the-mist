// Optional. Run node bundle.cjs to regenerate the standalone version.
const fs = require("node:fs");
const read = file => fs.readFileSync(file, "utf8");
let html = read("index.html");
for (const file of ["three.min.js","world.js"]) {
 const source = read(file).replace(/<\/script/gi, "<\\/script");
 html = html.replace('<script src="' + file + '"></script>', () => "<script>\n" + source + "\n</script>");
}
fs.writeFileSync("Jianghu.html", html+"\n<!--\n"+read("THREE-LICENSE.txt")+"\n-->\n");
