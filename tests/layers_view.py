"""Verify a single set of layer choices and click actual 3D clusters in Chromium."""

import os
import threading

from playwright.sync_api import expect, sync_playwright
from smoke import PREFIX, ProjectHandler, ProjectServer


def main():
    with ProjectServer(('127.0.0.1', 0), ProjectHandler) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        b = pw.chromium.launch(
            executable_path=os.getenv('CHROMIUM'),
            args=['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
        )
        p = b.new_page(viewport={'width': 1120, 'height': 750}, service_workers='block')
        p.set_default_timeout(90000)
        errors = []
        p.on('pageerror', lambda error: errors.append(str(error)))

        # Read the hit list after painting. Leave selection, projection and drawing intact.
        def inspect(route):
            response = route.fetch()
            source = response.text()
            start = '    const original = '
            assert source.count(start) == 1
            route.fulfill(
                response=response,
                body=source.replace(
                    start,
                    """    window.readPins=()=>({pins:targets.map(t=>({
                  x:t.u,y:t.v, items:(t.items||[t.a]).map(o=>({
                    name:o.title,id:o.row?.[9],group:o.group,note:!!o.note
                  }))
                }))});
                """
                    + start,
                ),
            )

        def inspect_relief(route):
            response = route.fetch()
            source = response.text()
            paint = 'paintPoints(ctx, bins, groups);'
            assert source.count(paint) == 1
            route.fulfill(
                response=response,
                body=source.replace(
                    paint,
                    paint
                    + """
                window.drawnRows=bins.flatMap(b=>b.rows.map(row=>[row[0],row[9]]));
            """,
                ),
            )

        p.route('**/src/relief.js', inspect_relief)
        p.route('**/src/explore.js', inspect)
        p.goto(f'http://127.0.0.1:{server.server_port}{PREFIX}?lang=en')
        p.click('#show')
        p.click('#clear')
        p.check('#groups [data-group="22"] input')
        p.click('#closeLayers')
        p.click('#openRelief')
        p.click('#settings3')
        p.click('#scenePanel summary')
        assert p.eval_on_selector_all(
            '#isoGroups input:checked', 'els=>els.map(e=>+e.dataset.layer)'
        ) == [22]
        assert p.locator('#isoEnemies').evaluate('e=>e.indeterminate')
        p.check('#isoGroups [data-layer="7"]')
        p.check('#isoAuto')
        p.uncheck('#isoGroups [data-layer="7"]')
        assert not p.evaluate(
            """async()=> (await import('./src/markers.js')).visible(14).some(r=>r[0]===7)"""
        )
        p.uncheck('#isoAuto')
        p.click('#isoGroups [data-layer="23"]')
        p.click('#closeSettings3')
        p.click('#reliefClose')
        assert p.eval_on_selector_all(
            '#groups input:checked', 'els=>els.map(e=>+e.dataset.layer).sort()'
        ) == [22, 23]
        print('Partial categories, explicit overrides and return to 2D passed', flush=True)
        expected = p.evaluate("""async()=>{
           const {atlasState:s}=await import('./src/ui.js'),{poi,routes}=await import('./src/catalog.js');
           for(const el of document.querySelectorAll('#groups input:not(:checked)'))el.click();
           s.notes=[[0,...routes[0][0].slice(0,2),'Private test marker']];
           return poi[0].map(r=>[r[0],r[9]]);
        }""")
        # Tier III includes spider 352629 at -29.5 m. Its projected marker
        # falls below the viewport if the fit only considers floor X and Z.
        for tier in (2, 1, 3, 0):
            p.select_option('#tier', index=tier)
            catalog = p.evaluate(
                """async tier=>{
              window.drawnRows=null;
              return (await import('./src/catalog.js')).poi[tier].map(r=>[r[0],r[9]])
            }""",
                tier,
            )
            p.click('#openRelief')
            p.wait_for_function('!!window.drawnRows')
            drawn = p.evaluate('drawnRows')
            assert sorted(drawn, key=str) == sorted(catalog, key=str), (
                tier + 1,
                len(drawn),
                len(catalog),
            )
            p.click('#reliefClose')
        print('Full relief matches the catalog on every tier', flush=True)
        p.click('#reliefBtn')
        p.wait_for_selector('#explorer[data-state=ready]')
        p.click('#exOrbit')
        p.eval_on_selector(
            '#exScene',
            """canvas=>{
            for(let i=0;i<15;i++) canvas.dispatchEvent(new WheelEvent('wheel',{deltaY:520}))
        }""",
        )
        p.wait_for_function('window.readPins && readPins().pins.length>22')
        pins = p.evaluate('readPins().pins')
        items = [item for pin in pins for item in pin['items']]
        actual = [[item['group'], item['id']] for item in items if item.get('group') is not None]
        assert len(pins) > 22
        assert actual and set(map(tuple, actual)) <= set(map(tuple, expected)), (
            len(actual),
            len(expected),
        )
        assert [i['name'] for i in items if i['note']] == ['Private test marker']
        pile = next(
            pin
            for pin in pins
            if 1 < len(pin['items']) < 12 and pin['items'][0]['name'] != pin['items'][1]['name']
        )
        box = p.locator('#exScene').bounding_box()
        p.mouse.click(box['x'] + pile['x'], box['y'] + pile['y'])
        expect(p.locator('#exCard b')).to_have_text(pile['items'][0]['name'])
        p.click('#exNext')
        expect(p.locator('#exCard b')).to_have_text(pile['items'][1]['name'])
        p.click('#exDismiss')
        p.click('#exOptions')
        p.uncheck('#exEnemies')
        p.uncheck('#exPins')
        p.click('#exHide')
        p.click('#exExit')
        expect(p.locator('#points3')).not_to_be_checked()
        p.click('#reliefClose')
        expect(p.locator('#mapPins')).not_to_be_checked()
        for layer in (9, 22, 23):
            expect(p.locator(f'#groups [data-group="{layer}"] input')).not_to_be_checked()
        p.click('#show')
        p.check('#mapPins')
        p.check('#veil')
        for layer in (4, 10, 11, 13, 15, 19, 20, 21, 22, 23, 24):
            expect(p.locator(f'.sceneLayers [data-layer="{layer}"]')).to_have_count(0)
        b.close()
        assert not errors, errors
        print('Full tier, cluster navigation, shared switches and spoilers passed')


if __name__ == '__main__':
    main()
