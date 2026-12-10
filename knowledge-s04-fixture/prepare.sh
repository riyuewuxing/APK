#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
src="$PWD/knowledge-s04-fixture"
out="$(realpath -m "$1")"
mkdir -p "$out"
cp -a knowledge-reader-figure-probe/. "$out/"
cp "$src/FixturePressureDeviceTest.kt" "$out/app/src/androidTest/java/org/example/readerfigureprobe/"
root="$out/app/src/main/assets"
mkdir -p "$root/vendor" "$out/evidence"
cp "$src/pressure.html" "$root/index.html"
python3 "$src/generate.py" "$root" | tee "$out/evidence/fixture-generation.log"
first="$(sha256sum "$root/fixture.json" | cut -d' ' -f1)"
python3 "$src/generate.py" "$root"
test "$(sha256sum "$root/fixture.json" | cut -d' ' -f1)" = "$first"
cp "$root/fixture-manifest.json" "$out/evidence/"
temp="$(mktemp -d)"; trap 'rm -rf "$temp"' EXIT
npm pack katex@0.16.8 --pack-destination "$temp" >/dev/null
tar -xzf "$temp/katex-0.16.8.tgz" -C "$temp"
cp "$temp/package/dist/"{katex.min.js,katex.min.css} "$root/vendor/"
cp -a "$temp/package/dist/fonts" "$root/vendor/"
test "$(git hash-object --no-filters "$root/vendor/katex.min.js")" = f5cd23aa762ad20e4bd0e8b435f1da7bc375edc9
python3 - "$out" <<'PY'
import hashlib,json,pathlib,sys
r=pathlib.Path(sys.argv[1]);m=json.loads((r/"source-manifest.json").read_text())
for f in m["files"]:
    b=(r/f["path"]).read_bytes()
    assert hashlib.sha1(b"blob "+str(len(b)).encode()+b"\0"+b).hexdigest()==f["git_blob"],f
print(f"{len(m['files'])} previously public exact renderer source blobs verified")
PY
node - "$root" <<'JS'
const path=require("node:path"),fs=require("node:fs"),vm=require("node:vm"),p=process.argv[2],j=JSON.parse(fs.readFileSync(path.join(p,"fixture.json"),"utf8"));
const sandbox={console,window:{},self:{},global:{}};vm.createContext(sandbox);vm.runInContext(fs.readFileSync(path.join(p,"vendor/katex.min.js"),"utf8"),sandbox);
const k=sandbox.katex||sandbox.window.katex||sandbox.self.katex;
if(j.contract!=="TEST_ONLY"||j.sections.length!==54||j.branches.length!==18||k.version!=="0.16.8")throw Error("manifest mismatch");
for(const [id,src] of Object.entries(j.math)){
  if(!k.renderToString(src,{displayMode:true,throwOnError:true,trust:false}).includes("katex"))throw Error(id);
}
console.log("KaTeX "+k.version+" exact app asset / "+Object.keys(j.math).length+" unique fixture formulae / 0 parse failures");
JS
git rev-parse HEAD | tee "$out/evidence/public-source-sha.txt"
cp "$out/source-manifest.json" "$out/evidence/exact-renderer-source-manifest.json"
(
 cd "$out"
 cat >> app/build.gradle.kts <<'GRADLE'

android { buildTypes.getByName("release").isMinifyEnabled = true }
dependencies { testImplementation("junit:junit:4.13.2") }
GRADLE
 mkdir -p app/src/test/java/org/example/readerfigureprobe
 cp "$src/RendererContractProjectionTest.kt" app/src/test/java/org/example/readerfigureprobe/
 { sha256sum app/build.gradle.kts; find app/src -type f -print0 | sort -z | xargs -0 sha256sum; } > evidence/sources.sha256
)
