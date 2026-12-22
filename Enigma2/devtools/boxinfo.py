import re,glob,hashlib
keys=set()
for f in glob.glob('/usr/lib/enigma2/python/**/*.py',recursive=True):
    keys|=set(re.findall(r'BoxInfo\.getItem\("([a-z0-9_]+)"',open(f,encoding='utf-8',errors='ignore').read()))
d={k:"''" for k in keys}
for k in "hdmifhdin hdmihdin scart rca avjack yuv dvi scartyuv transcoding multitranscoding smallflash middleflash wol wwol ci multiboot kexecmb chkrootmb grautec rust upx overrideactive checksumerror hasMultiTuner lcd".split(): d[k]='False'
d.pop('overrideactive',0); d.pop('checksumerror',0)
d.update(machinebuild="'sdltest'",model="'sdltest'",displaybrand="'Test'",brand="'test'",displaymodel="'PC'",displaytype="''",socfamily="'generic'",rcname="'dmm1'",imageversion="'8.1'",imgversion="'8.1'",imagebuild="'1'",imgrevision="'1'",imagedevbuild="''",displaydistro="'openATV'",distro="'openatv'",architecture="'x86_64'",platform="'generic'",mediaservice="'enigma2-plugin-systemplugins-serviceapp'",fhdskin="True",compiledate="'20261222'",driversdate="'20261222'",imglanguage="'multi'",feedsurl="''",rctype="0",fpu="'x'",timerwakeupmode="0")
t='\n'.join('%s=%s'%i for i in sorted(d.items()))+'\n'
open('/usr/lib/enigma.info','w').write(t+'checksum=x\n')
