import assert from "node:assert/strict"
import test from "node:test"
import {mkdtemp,readFile,mkdir,writeFile,rm,access} from "node:fs/promises"
import {tmpdir} from "node:os"
import {dirname,join,relative,resolve} from "node:path"
import {fileURLToPath,pathToFileURL} from "node:url"
import {transform} from "esbuild"
import ts from "typescript"

test("the spell importer loads through native Node ESM with its unbundled runtime dependencies",async()=>{
 const root=fileURLToPath(new URL("../../../",import.meta.url))
 const output=await mkdtemp(join(tmpdir(),"dnd-spell-node-"))
 const emitted=new Set()
 async function emit(source){
  if(emitted.has(source))return
  emitted.add(source)
  const {code}=await transform(await readFile(source,"utf8"),{loader:"ts",format:"esm",target:"node24"})
  const destination=join(output,relative(root,source).replace(/\.ts$/,".js"))
  await mkdir(dirname(destination),{recursive:true})
  await writeFile(destination,code)
  for(const {fileName:specifier} of ts.preProcessFile(code).importedFiles){
   if(!specifier.startsWith("."))continue
   assert.match(specifier,/\.js$/,`Node runtime import must include .js: ${relative(root,source)} -> ${specifier}`)
   const dependency=resolve(dirname(source),specifier.replace(/\.js$/,".ts"))
   await access(dependency)
   await emit(dependency)
  }
 }
 try{
  await writeFile(join(output,"package.json"),JSON.stringify({type:"module"}))
  const entry="apps/web/src/models/magic/spells/spellJson.ts"
  await emit(join(root,entry))
  // Bundled browser builds resolve extensionless paths; the production function uses native ESM.
  const module=await import(pathToFileURL(join(output,entry.replace(/\.ts$/,".js"))).href)
  const spell=module.parseSpellJson(JSON.stringify({name:"Teste ESM",slotLevel:0,school:"evocation"}),{index:"esm-test",homebrew:true})
  assert.equal(spell.name,"Teste ESM")
  assert.equal(spell.index,"esm-test")
  assert.ok(emitted.size>=3,"exercise the importer and its real transitive dependencies")
 }finally{await rm(output,{recursive:true,force:true})}
})
