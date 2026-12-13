"""Build a search index of short item names for a local Spark 0.4 installation."""

import argparse
import json
import re
from pathlib import Path
from xml.etree import ElementTree

DATA = Path(__file__).resolve().parents[1] / 'docs/data/v0.4'
CODES = {'cn': 'zh', 'cz': 'cs', 'ua': 'uk', 'tur': 'tr'}


def item_names(asset: bytes, expected: dict[str, str]) -> dict[str, dict[str, str]]:
    result = {}
    for start in re.finditer(rb'<LocalizedData [^>]*>', asset):
        end = asset.index(b'</LocalizedData>', start.end()) + len(b'</LocalizedData>')
        root = ElementTree.fromstring(asset[start.start() : end])
        code = root.attrib['languageCode']
        locale = CODES.get(code, code)
        if locale in result:
            raise ValueError(f'Duplicate locale {locale}')
        labels = {
            node.attrib['id']: ' '.join(''.join(node.itertext()).split())
            for node in root.findall('Item')
            if node.get('id') in expected
        }
        result[locale] = {key: value for key, value in labels.items() if value}
    if result.get('en') != expected:
        raise ValueError('Check game version and English catalog names')
    return result


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('sharedassets0', type=Path)
    args = parser.parse_args()
    items = json.loads((DATA / 'items.json').read_text())
    expected = {row.get('key', row['id']): row['name'] for group in items.values() for row in group}
    names = item_names(args.sharedassets0.read_bytes(), expected)
    for code, labels in sorted(names.items()):
        print(code, len(labels), '/', len(expected))
    (DATA / 'item-names.json').write_text(
        json.dumps(names, ensure_ascii=False, sort_keys=True, indent=2) + '\n'
    )


if __name__ == '__main__':
    main()
