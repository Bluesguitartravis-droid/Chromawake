p='index.html'; s=open(p).read()
old_start=s.index('    <div id="title-overlay"')
old_end=s.index('    <div id="boon-overlay"')
new=open('tools/v040/frontend.html').read()
s=s[:old_start]+new+'\n'+s[old_end:]
css=open('tools/v040/frontend.css').read()
i=s.index('  </style>')
s=s[:i]+css+s[i:]
open(p,'w').write(s)
