from smoke import *
import sys
mode=sys.argv[1]
with ProjectServer(('127.0.0.1',0),ProjectHandler) as server,sync_playwright() as pw:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    url=f'http://127.0.0.1:{server.server_port}{PREFIX}'
    b=pw.webkit.launch()
    failures=0
    for i in range(8):
        page=b.new_page(service_workers='block' if mode=='nosw' else 'allow')
        if mode=='direct':
            page.add_init_script('window.Worker=undefined')
        if mode=='stop':
            page.add_init_script("""const workers=[];window.Worker=class extends Worker {
             constructor(...a){super(...a);workers.push(this)}};
             addEventListener('pagehide',()=>workers.forEach(w=>w.terminate()))""")
        bad=[]
        phase=[]
        page.on('pageerror',lambda err:bad.append((str(err),page.url,err.stack,phase[-5:])))
        page.on('requestfailed',lambda req:phase.append((req.url.split('/')[-1],req.failure)))
        page.on('framenavigated',lambda f:phase.append(('navigate',f.url)))
        page.on('worker',lambda w:phase.append(('worker',w.url.split('/')[-1])))
        test_languages(page,url)
        page.close()
        failures+=int(bool(bad))
        print(i,'Errors',bad,flush=True)
    print('Summary',mode,failures)
    b.close()
    assert not failures
