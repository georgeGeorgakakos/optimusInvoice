/**
 * win-tools.cjs — two repairs for electron-builder when it makes the Windows installer.
 * Loaded by build.mjs.
 *
 * On Windows: to put the icon and version into the .exe it downloads a package with
 * symbolic links, which Windows lets only administrators unpack. Here the .exe is
 * changed directly, so a normal account is enough.
 *
 * On Linux: it uses Wine twice, for the same step and to run an installer that writes the
 * uninstaller. Both can be done by reading the files.
 */
const path = require("node:path");
const fs = require("node:fs");
const Module = require("node:module");
const load = Module._load;

async function editResources([file, ...args]) {
    const { NtExecutable, NtExecutableResource, Data, Resource } = require("resedit");
    const value = name => args[args.indexOf(name) + 1];
    const exe = NtExecutable.from(fs.readFileSync(file)), res = NtExecutableResource.from(exe);
    const info = Resource.VersionInfo.fromEntries(res.entries)[0];
    const lang = info.getAllLanguagesForStringValues()[0];
    args.forEach((a, i) => { if (a === "--set-version-string") info.setStringValues(lang, { [args[i + 1]]: args[i + 2] ?? "" }); });
    const four = v => [...v.split("."), 0, 0, 0].slice(0, 4).map(n => parseInt(n, 10) || 0);
    info.setFileVersion(...four(value("--set-file-version")), lang.lang);
    info.setProductVersion(...four(value("--set-product-version")), lang.lang);
    info.outputToResourceEntries(res.entries);
    if (args.includes("--set-icon")) {
        const icons = Data.IconFile.from(fs.readFileSync(value("--set-icon"))).icons.map(i => i.data);
        const group = Resource.IconGroupEntry.fromEntries(res.entries)[0];
        Resource.IconGroupEntry.replaceIconsForResource(res.entries, group.id, group.lang, icons);
    }
    res.outputResource(exe);
    fs.writeFileSync(file, Buffer.from(exe.generate()));
}

Module._load = function (request, parent, isMain) {
    const m = load.apply(this, arguments);
    if (request === "builder-util" && m.executeAppBuilder && !m.patched) {
        const run = m.executeAppBuilder;
        const shim = Object.create(m, {
            patched: { value: true },
            executeAppBuilder: { value: (args, ...rest) => (args[0] === "rcedit" ? editResources(JSON.parse(args[2])) : run(args, ...rest)) },
        });
        require.cache[Module._resolveFilename(request, parent)].exports = shim;
        return shim;
    }
    if (!/[\\/]wine$/.test(request) || !m.execWine || m.patched) return m;
    const shim = {
        ...m, patched: true,
        async execWine(file, _file64, args = []) {
            if (/rcedit/.test(file)) return editResources(args);
            const { UninstallerReader } = require(path.join(path.dirname(parent.filename), "nsisUtil.js"));
            return UninstallerReader.exec(file, path.join(path.dirname(file), `${path.basename(file, "exe")}__uninstaller.exe`));
        },
    };
    require.cache[Module._resolveFilename(request, parent)].exports = shim;
    return shim;
};
