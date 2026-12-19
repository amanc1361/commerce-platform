#!/usr/bin/env python3
import hashlib,pathlib,sys,zipfile
root=pathlib.Path(sys.argv[1])
allowed_root={'.env','compose.yaml','Caddyfile','credentials.txt','README.fa.md','AI-INSTRUCTIONS.md','manifest.json','verification.json','images.tar.gz','SHA256SUMS','HTML-TO-COMMERCE.fa.md','CONTINUE-PROJECT-PROMPT.fa.md','PROJECT-BRIEF.example.fa.md','apply-guides.py'}
allowed_api={'index.html','swagger-init.js','swagger-ui.css','swagger-ui-bundle.js','swagger-ui-standalone-preset.js','swagger-ui-bundle.js.LICENSE.txt','swagger-ui-standalone-preset.js.LICENSE.txt','LICENSE','NOTICE','openapi.json','route-catalog.json','coverage.json','postman.json'}
for path in root.rglob('*'):
    if path.is_file():
        relative=path.relative_to(root)
        allowed=(len(relative.parts)==1 and relative.name in allowed_root) or (len(relative.parts)==2 and relative.parts[0]=='api' and relative.name in allowed_api)
        if not allowed:raise SystemExit('Refusing to deliver an unexpected file: '+str(relative))
files=sorted(p for p in root.rglob('*') if p.is_file() and p.name!='SHA256SUMS')
checks=[]
for p in files:
    with p.open('rb') as stream:digest=hashlib.file_digest(stream,'sha256').hexdigest()
    checks.append(digest+'  '+p.relative_to(root).as_posix()+'\n')
(root/'SHA256SUMS').write_text(''.join(checks))
archive=root.parent/(root.name+'.zip')
with zipfile.ZipFile(archive,'w',compression=zipfile.ZIP_STORED) as z:
    for p in sorted(root.rglob('*')):
        if p.is_file():z.write(p,root.name+'/'+p.relative_to(root).as_posix())
print('Deliver:',archive)
