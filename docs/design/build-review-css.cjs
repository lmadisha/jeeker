const fs=require('fs'),path=require('path'),vm=require('vm');
const root=path.resolve(__dirname),folder=path.join(root,'stitch/screens');
const merged={};
function merge(a,b){for(const [k,v]of Object.entries(b||{})){if(v&&typeof v==='object'&&!Array.isArray(v)){a[k]??={};merge(a[k],v)}else a[k]=v;}return a}
for(const f of fs.readdirSync(folder).filter(f=>f.endsWith('.html'))){
 const html=fs.readFileSync(path.join(folder,f),'utf8');
 for(const s of html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)){
  if(!s[1].includes('tailwind.config'))continue;
  const context={tailwind:{}};
  try{vm.runInNewContext(s[1],context,{timeout:200});merge(merged,context.tailwind.config?.theme?.extend)}catch(e){process.stderr.write(f+': config not merged\n')}
 }
}
merged.colors={...merged.colors,surface:'#f7f7f2',background:'#f7f7f2','surface-bright':'#f7f7f2','surface-container-low':'#f1f1eb','surface-container':'#edeee6','surface-container-high':'#e7e9df','surface-container-highest':'#e1e4d8','surface-variant':'#e1e4d8','on-surface':'#182021','on-background':'#182021',primary:'#2447e8','primary-container':'#2447e8','on-primary':'#ffffff','on-primary-container':'#ffffff'};
fs.writeFileSync('/tmp/jeeker-tailwind.config.cjs','module.exports='+JSON.stringify({content:[path.join(root,'reviewed/*.html')],theme:{extend:merged}},null,2));
fs.writeFileSync('/tmp/jeeker-review-input.css','@tailwind base;\n@tailwind components;\n@tailwind utilities;\n');
