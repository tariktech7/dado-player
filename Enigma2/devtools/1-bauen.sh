set -eo pipefail
mkdir -p ~/enigma2-test/stub; cd ~/enigma2-test/stub
cat > t.c <<'C'
int tuxtxt_run_ui(int p,int d){return 0;} int tuxtxt_init(){return 0;} void tuxtxt_start(int p,int d){} int tuxtxt_stop(){return 0;} void tuxtxt_close(){} void tuxtxt_handlePressedKey(int k){} void tuxtxt_enabledebug(){}
C
gcc -shared -fPIC t.c -o /usr/local/lib/libtuxtxt.so; ldconfig
mkdir -p /usr/local/lib/pkgconfig
printf 'Name: tuxbox-tuxtxt\nDescription: stub\nVersion: 1\nLibs: -L/usr/local/lib -ltuxtxt\nCflags:\n' > /usr/local/lib/pkgconfig/tuxbox-tuxtxt.pc
export PKG_CONFIG_PATH=/usr/local/lib/pkgconfig PYTHON_LIBS="-lpython3.12" PYTHON_CPPFLAGS="-I/usr/include/python3.12" PYTHON_EXTRA_LIBS="-ldl -lm" PYTHON_EXTRA_LDFLAGS="-Xlinker -export-dynamic"
cd ~/enigma2-test/enigma2
[ -f configure ] || ./autogen.sh
./configure --prefix=/usr --with-libsdl=yes --with-boxtype=none --with-gstversion=1.0 --without-libvugles2 CXXFLAGS="-O1 -Wno-error -fpermissive" || { tail -40 config.log; exit 1; }
echo CONFIGURE_OK
echo READY
