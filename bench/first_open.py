"""Compare cold 2D map startup on two deployed builds with Chromium."""

import argparse
import json
import os
import statistics
from collections import Counter
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit

from browser_scripts import script
from playwright.sync_api import sync_playwright

WATCH = script('bench/first-open.ts', 'watchFirstMap')
RESULT = script('bench/first-open.ts', 'firstMap')
NETWORK = {
    'offline': False,
    'latency': 40,
    'downloadThroughput': 6_250_000,
    'uploadThroughput': 1_250_000,
    'connectionType': 'ethernet',
}


def diagnose(page, errors, failed):
    # Read Playwright's buffers only after a failed sample. Routing or tracing
    # every request during navigation changes the cold load being measured.
    report = {
        'errors': errors,
        'networkFailures': failed,
        'pageClosed': page.is_closed(),
    }
    if report['pageClosed']:
        return report
    report['workers'] = [urlsplit(worker.url).path for worker in page.context.service_workers]
    report['console'] = [
        message.text[:500]
        for message in page.console_messages()
        if message.type in ('warning', 'error')
    ][-10:]
    recent = page.requests()  # At most 100 requests. Never wait on a stalled response.
    report['recentRequests'] = len(recent)
    problems = []
    for request in recent:
        response = request.existing_response
        status = response.status if response else None
        if status is None or status >= 400:
            problems.append([urlsplit(request.url).path, status])
    report['httpErrorsOrMissingHeaders'] = problems
    try:
        report['lang'] = page.locator('html').get_attribute('lang', timeout=1000)
        report['elements'] = {
            selector: page.locator(selector).count()
            for selector in (
                'header[inert]',
                '#wrap[inert]',
                '#startup',
                '#startup.failed',
                '#map',
            )
        }
        report['probeCompleted'] = bool(page.evaluate(RESULT))
    except Exception as error:
        report['inspectionError'] = str(error)
    return report


def measure(browser, url, lang):
    target = urlsplit(url)
    query = [(k, v) for k, v in parse_qsl(target.query, keep_blank_values=True) if k != 'lang']
    target = target._replace(query=urlencode([*query, ('lang', lang)]))
    context = browser.new_context(
        viewport={'width': 1440, 'height': 900}, device_scale_factor=1, locale=lang
    )
    page = None
    errors = []
    failed = []
    try:
        page = context.new_page()
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.on('requestfailed', lambda r: failed.append([urlsplit(r.url).path, r.failure]))
        cdp = context.new_cdp_session(page)
        cdp.send('Network.enable')
        cdp.send('Network.emulateNetworkConditions', NETWORK)
        page.add_init_script(WATCH + '()')
        page.goto(target.geturl(), wait_until='commit')
        sample = page.wait_for_function(RESULT).json_value()
        assert not errors, errors
        assert sample['visible'] and sample['lang'] == lang and sample['tiers'] == 4
        assert sample['colors'] > 100 and sample['lit'] > 20, 'Blank map'
        resources = [r for r in sample['resources'] if r['transfer']]
        counts = Counter(r['path'] for r in resources)
        for layer in ('geometry', 'survey', 'contours', 'containers'):
            for tier in range(1, 5):
                suffix = f'/{layer}-{tier}.json'
                assert any(path.endswith(suffix) for path in counts), f'Missing {suffix}'
        sample['bytes'] = sum(r['encoded'] for r in resources)
        sample['repeats'] = {path: n for path, n in counts.items() if n > 1}
        return sample
    except Exception as error:
        if page is not None:
            try:
                error.add_note(json.dumps(diagnose(page, errors, failed), ensure_ascii=False))
            except Exception as failure:
                error.add_note(f'Browser inspection failed: {failure}')
        raise
    finally:
        context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--rounds', type=int, default=6)
    parser.add_argument('--journal', type=Path, help='Save completed samples to a new JSONL file')
    args = parser.parse_args()
    if args.rounds < 1:
        parser.error('Expected a positive number of rounds')
    urls = {'base': os.environ['BASE_URL'], 'candidate': os.environ['CANDIDATE_URL']}
    if args.journal:
        args.journal.touch(exist_ok=False)
    samples = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM'))
        version = browser.version
        for n in range(args.rounds):
            for lang in ('ru', 'en') if n % 2 else ('en', 'ru'):
                order = list(urls)
                if (n + int(lang == 'ru')) % 2:
                    order.reverse()
                for build in order:
                    try:
                        sample = dict(build=build, run=n, **measure(browser, urls[build], lang))
                    except Exception as error:
                        error.add_note(
                            f'Round {n + 1}/{args.rounds}, {build}, {lang}, {len(samples)} complete'
                        )
                        raise
                    samples.append(sample)
                    if args.journal:
                        with args.journal.open('a', encoding='utf-8') as journal:
                            print(json.dumps(sample), file=journal)
        browser.close()

    summary = {}
    for lang in ('en', 'ru'):
        times = {}
        for build in urls:
            rows = [s for s in samples if s['lang'] == lang and s['build'] == build]
            times[build] = {
                key: round(statistics.median(r[key] for r in rows), 1)
                for key in ('painted', 'unlocked', 'bytes')
            }
        change = times['candidate']['painted'] / times['base']['painted'] - 1
        summary[lang] = dict(**times, change_percent=round(change * 100, 1))
    print(json.dumps(dict(chromium=version, network=NETWORK, summary=summary, samples=samples)))


if __name__ == '__main__':
    main()
