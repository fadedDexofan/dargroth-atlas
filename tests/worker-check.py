from smoke import *
with ProjectServer(('127.0.0.1',0),ProjectHandler) as server,sync_playwright() as pw:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    b=getattr(pw,os.environ['BROWSER']).launch()
    page=b.new_page()
    page.add_init_script("""window.framesDrawn=0;
      window.Worker=class extends Worker{
        constructor(...args){
          super(...args);
          this.addEventListener('message',e=>{if(e.data.image) window.framesDrawn++});
        }
      };""")
    page.goto(f'http://127.0.0.1:{server.server_port}{PREFIX}')
    page.wait_for_function('window.framesDrawn>=2')
    page.click('#plus')
    page.wait_for_function('window.framesDrawn>=3')
    print('Floor worker images',page.evaluate('window.framesDrawn'))
    b.close()
