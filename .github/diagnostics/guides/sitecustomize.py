"""Collect failure evidence for the two Chromium Guides browser journeys."""

import heapq
import json
import os
import sys
import time
from collections import deque
from functools import wraps
from pathlib import Path

script = Path(sys.argv[0]).resolve()
document_labels = {'atlas-shared-1', 'atlas-shared-2', 'atlas-items-en', 'atlas-items-ru'}


class RecentTrace:
    """Keep the latest events by trace timestamp, not CDP delivery order."""

    def __init__(self, limit=4000, meta_limit=512):
        self.limit = limit
        self.meta_limit = meta_limit
        self.events = []
        self.metadata = {}
        self.clock_events = {}
        self.document_marks = deque(maxlen=8)
        self.event_count = 0
        self.metadata_dropped = 0
        self.buffer_peak = None

    def add(self, event):
        row = {
            key: event[key] for key in ('name', 'ph', 'ts', 'dur', 'tdur', 'pid', 'tid') if key in event
        }
        if event.get('name') == 'TimeStamp':
            data = event.get('args', {}).get('data', {})
            if row.get('ph') == 'I' and data.get('message') in document_labels:
                self.document_marks.append(
                    {**row, 'label': data['message'], 'frame': data.get('frame')}
                )
            return
        if event.get('ph') == 'M':
            key = (row.get('pid'), row.get('tid'), row.get('name'))
            if key not in self.metadata and len(self.metadata) >= self.meta_limit:
                self.metadata_dropped += 1
                return
            self.metadata[key] = {**row, 'args': event.get('args', {})}
            return
        if event.get('ph') == 'c':
            marker = event.get('args', {}).get('sync_id')
            if marker in {'atlas_trace_start', 'atlas_trace_end'}:
                self.clock_events[marker] = {**row, 'marker': marker}
            return
        if 'ts' not in row:
            return
        self.event_count += 1
        item = (row['ts'], self.event_count, row)
        if len(self.events) < self.limit:
            heapq.heappush(self.events, item)
        else:
            heapq.heappushpop(self.events, item)

    def buffer(self, packet):
        use = packet.get('percentFull', packet.get('value'))
        if use is not None:
            self.buffer_peak = use if self.buffer_peak is None else max(self.buffer_peak, use)

    def report(self, completion):
        return {
            'events': [row for _, _, row in sorted(self.events)],
            'process_metadata': list(self.metadata.values()),
            'clock_events': list(self.clock_events.values()),
            'document_marks': list(self.document_marks),
            'dropped_by_event_cap': self.event_count - len(self.events),
            'dropped_by_metadata_cap': self.metadata_dropped,
            'browser_buffer_peak_fraction': self.buffer_peak,
            'browser_data_loss': next(
                (row['dataLossOccurred'] for row in completion if 'dataLossOccurred' in row), None
            ),
        }


if script.name in {'item_journey.py', 'view_switch.py'}:
    from playwright.sync_api import (
        Browser,
        BrowserContext,
        BrowserType,
        Error,
        Locator,
        LocatorAssertions,
        Page,
    )
    from playwright.sync_api._context_manager import PlaywrightContextManager

    os.environ['DEBUG'] = 'pw:api'
    original_launch = BrowserType.launch
    original_close = Browser.close
    original_exit = PlaywrightContextManager.__exit__
    live = {}
    actions = deque(maxlen=128)
    captured = []
    document_samples = {}
    names = {
        'CommandBufferProxyImpl::WaitForGetOffset',
        'LayerTreeHost::~LayerTreeHost',
        'CommandBufferService:PutChanged',
        'ProxyImpl::FinishGLOnImplThread',
        'RasterImplementation::Finish',
        'CommandBufferHelper::Finish',
    }

    def clock_anchor(cdp, name):
        sample = {'name': name, 'wall_ns': time.time_ns(), 'monotonic_before_ns': time.monotonic_ns()}
        try:
            cdp.send('Tracing.recordClockSyncMarker', {'syncId': name})
        except Exception as exc:
            sample['error'] = str(exc)
        sample['monotonic_after_ns'] = time.monotonic_ns()
        return sample

    def mark_document(page, label):
        if page.context.browser not in live:
            return
        sample = {'monotonic_before_ns': time.monotonic_ns()}
        try:
            # Use a bounded main-world probe rather than a Locator visibility check.
            handle = page.wait_for_function(
                'label => { console.timeStamp(label); return true; }',
                arg=label,
                timeout=300,
            )
            sample['monotonic_after_ns'] = time.monotonic_ns()
            handle.dispose()
        except Error as exc:
            sample['error_type'] = type(exc).__name__
        document_samples[label] = sample

    def watch(owner, method):
        original = getattr(owner, method)

        @wraps(original)
        def observed(self, *args, **kwargs):
            caller = sys._getframe(1)
            if caller.f_code.co_filename != str(script):
                return original(self, *args, **kwargs)
            phase = caller.f_code.co_name
            language = caller.f_locals.get('language', caller.f_locals.get('lang'))
            if method == 'set_viewport_size':
                viewport = args[0] if args else kwargs.get('viewport_size')
                if phase != 'armor_layout' or viewport != {'width': 410, 'height': 660}:
                    return original(self, *args, **kwargs)
                if language in ('en', 'ru'):
                    mark_document(self, f'atlas-items-{language}')
            elif method == 'evaluate' and phase != 'journey':
                return original(self, *args, **kwargs)
            elif owner is BrowserContext:
                if phase != 'shared_list':
                    return original(self, *args, **kwargs)
                for index, page in enumerate(self.pages[:2], 1):
                    mark_document(page, f'atlas-shared-{index}')
            record = {
                'action': f'{owner.__name__}.{method}',
                'phase': phase,
                'line': caller.f_lineno,
                'language': language if language in ('en', 'ru') else None,
                'start_wall_ns': time.time_ns(),
                'start_monotonic_ns': time.monotonic_ns(),
            }
            try:
                result = original(self, *args, **kwargs)
            except BaseException as exc:
                record['error_type'] = type(exc).__name__
                raise
            else:
                return result
            finally:
                record.update(end_monotonic_ns=time.monotonic_ns(), end_wall_ns=time.time_ns())
                actions.append(record)

        setattr(owner, method, observed)

    for owner, methods in (
        (Locator, ('click', 'focus', 'press', 'tap', 'fill', 'select_option')),
        (Page, ('click', 'tap')),
        (LocatorAssertions, ('to_be_visible', 'to_be_hidden', 'to_be_focused')),
    ):
        for method in methods:
            watch(owner, method)

    items = script.name == 'item_journey.py'
    if items:
        watch(BrowserContext, 'close')
        watch(Page, 'set_viewport_size')
        watch(Locator, 'evaluate')

    def launch(engine, *args, **kwargs):
        browser = original_launch(engine, *args, **kwargs)
        if engine.name != 'chromium':
            return browser
        try:
            cdp = browser.new_browser_cdp_session()
            trace = RecentTrace()
            complete = []
            clocks = []
            features = cdp.send('SystemInfo.getInfo')['gpu']['featureStatus']

            def batch(data):
                for event in data['value']:
                    if (
                        event.get('ph') in {'M', 'c'}
                        or event.get('name') in names
                        or (items and event.get('name') == 'TimeStamp')
                        or event.get('dur', 0) >= 100_000
                    ):
                        trace.add(event)

            cdp.on('Tracing.dataCollected', batch)
            cdp.on('Tracing.tracingComplete', lambda result: complete.append(result))
            cdp.on('Tracing.bufferUsage', lambda result: trace.buffer(result))
            cdp.send(
                'Tracing.start',
                {
                    'transferMode': 'ReportEvents',
                    'bufferUsageReportingInterval': 1000,
                    'traceConfig': {
                        'recordMode': 'recordContinuously',
                        'includedCategories': ['toplevel', 'cc', 'gpu']
                        + (['devtools.timeline'] if items else []),
                    },
                },
            )
            clocks.append(clock_anchor(cdp, 'atlas_trace_start'))
            live[browser] = (cdp, trace, complete, clocks, features, browser.version)
        except Exception as exc:
            captured.append({'trace_error': str(exc)})
        return browser

    def stop(browser):
        if browser not in live:
            return
        cdp, trace, complete, clocks, features, version = live.pop(browser)
        try:
            clocks.append(clock_anchor(cdp, 'atlas_trace_end'))
            cdp.send('Tracing.end')
            deadline = time.monotonic() + 8
            while not complete and time.monotonic() < deadline:
                cdp.send('Browser.getVersion')
                time.sleep(0.05)
        except Exception as exc:
            complete.append({'trace_error': str(exc)})
        captured.append(
            {
                'browser_version': version,
                'gpu_features': features,
                'clocks': clocks,
                'completion': complete,
                **trace.report(complete),
            }
        )

    def close(browser, *args, **kwargs):
        stop(browser)
        return original_close(browser, *args, **kwargs)

    def leave(manager, *args):
        for browser in list(live):
            stop(browser)
        return original_exit(manager, *args)

    BrowserType.launch = launch
    Browser.close = close
    PlaywrightContextManager.__exit__ = leave
    original_excepthook = sys.excepthook

    def report(kind, value, traceback):
        try:
            for browser in list(live):
                stop(browser)
            output = Path(os.environ['ATLAS_TRACE_DIR']) / f'{script.stem}.json'
            output.write_text(
                json.dumps(
                    {
                        'browsers': captured,
                        'actions': list(actions),
                        'document_samples': document_samples,
                    }
                ),
                encoding='utf-8',
            )
        finally:
            original_excepthook(kind, value, traceback)

    sys.excepthook = report
