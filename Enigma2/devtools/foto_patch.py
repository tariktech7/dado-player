import os
p=os.path.expanduser('~/enigma2-test/enigma2/lib/gdi/sdl.cpp'); s=open(p).read()
if 'e2shot' not in s:
    s=s.replace('''		if (SDL_WaitEvent(&event)) {''','''		if (m_window && access("/tmp/e2shot", F_OK) == 0) {
			SDL_SaveBMP(m_osd, "/tmp/e2shot.bmp.part");
			rename("/tmp/e2shot.bmp.part", "/tmp/e2shot.bmp");
			unlink("/tmp/e2shot");
		}
		if (SDL_WaitEventTimeout(&event, 100)) {''')
    s=s.replace('#include <SDL2/SDL.h>','#include <SDL2/SDL.h>\n#include <unistd.h>\n#include <cstdio>')
    open(p,'w').write(s)
