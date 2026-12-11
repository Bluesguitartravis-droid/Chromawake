
p='src/systems/TitleBackdrop.ts'; s=open(p).read()
for a,b in [("this.prism.position.set(this.cx, 4.6, this.cz);","this.prism.position.set(this.cx, 3.1, this.cz);"),("this.prism.position.y = 4.6 + Math.sin","this.prism.position.y = 3.1 + Math.sin"),("this.prism.scale.set(1, 1.55, 1);","this.prism.scale.set(0.8, 1.25, 0.8);"),("private readonly cx = -4.2;","private readonly cx = -5.2;")]:
    assert s.count(a)==1, a; s=s.replace(a,b)
open(p,'w').write(s)
h=open('index.html').read()
a="    .intro-backdrop.fresh .intro-card { animation: introIn 1.0s ease-out both; }"
assert h.count(a)==1
h=h.replace(a,"    .intro-backdrop .intro-card { margin-bottom: 14vh; }\n"+a)
open('index.html','w').write(h)
print('ok')