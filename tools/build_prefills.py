# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["UnityPy==1.25.4", "TypeTreeGeneratorAPI==0.0.10"]
# ///
"""Extract authored item keys from the installed 0.4 Mono scenes, without using saves."""

import argparse
import hashlib
import json
from pathlib import Path
from zipfile import ZipFile

DATA = Path(__file__).resolve().parents[1] / 'web/data/v0.4'
ASSEMBLY = '61bb0c529a355f12894f2c51b85a4981018abd20d7b477d4e505b8e798cebfad'
HOTFIX_0402 = '892a12894170c4633feca30b5170cb377995e459990ac6c0f5ca525f89b19159'
BUILDS = {ASSEMBLY, HOTFIX_0402}


def index_build(folder):
    builds = set()
    for tier in range(1, 5):
        with ZipFile(folder / f'tier-{tier}-index.zip') as archive:
            builds.add(json.loads(archive.read('report.json'))['assembly'])
    if len(builds) != 1 or not builds <= BUILDS:
        raise ValueError('Use four scene indices from the same audited Mono build.')
    return builds.pop()


def components(obj):
    for entry in obj.parse_as_object().m_Component:
        ref = entry.component
        if ref.m_PathID and ref.type.name == 'MonoBehaviour':
            yield ref.deref()


def item_key(obj, known):
    if obj.type.name != 'GameObject':
        return None
    keys = []
    for component in components(obj):
        fields = component.read_typetree()
        key = fields.get('ItemName')
        if key:
            keys.append(key)
    return keys[0] if len(keys) == 1 and keys[0] in known else None


def authored(fields, resolve):
    refs = fields.get('Prefabs')
    if not isinstance(refs, list):
        raise ValueError('Missing serialized Container.Prefabs')
    # No authored entries does not prove the container will be empty at runtime.
    if not refs:
        return []
    keys = []
    for ref in refs:
        if not isinstance(ref, dict) or not ref.get('m_PathID'):
            return None
        key = resolve(ref)
        if not key:
            return None
        keys.append(key)
    return keys


def tier_items(root, tier, rows, known, generator):
    import UnityPy
    from UnityPy.classes.PPtr import PPtr

    env = UnityPy.Environment()
    env.path = str(root)
    env.typetree_generator = generator
    scene = env.load_file(str(root / f'level{tier + 1}'))
    result = {}
    skipped = 0
    for row in rows:
        if row[0] != 7:
            continue
        transform = scene.objects[row[9]]
        if transform.type.name != 'Transform':
            raise ValueError(f'Unexpected transform for {row[9]}')
        obj = transform.parse_as_object().m_GameObject.deref()
        parts = {}
        for part in components(obj):
            script = part.parse_monobehaviour_head().m_Script.deref_parse_as_object()
            parts[script.m_ClassName] = part
        if 'Container' not in parts or 'BoxAction' not in parts:
            raise ValueError(f'Unexpected component set for {row[9]}')

        def resolve(ref):
            pointer = PPtr(assetsfile=scene, m_FileID=ref['m_FileID'], m_PathID=ref['m_PathID'])
            return item_key(pointer.deref(), known)

        keys = authored(parts['Container'].read_typetree(), resolve)
        if keys is None:
            skipped += 1
        elif keys:
            result[row[9]] = keys
    print(f'Tier {tier}: {len(result)} authored lists, {skipped} unresolved lists')
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--data', required=True, type=Path, help='Game data folder or macOS .app')
    parser.add_argument('--out', type=Path, default=DATA / 'prefills.json')
    args = parser.parse_args()
    root = args.data.expanduser().resolve()
    if (root / 'Contents/Resources/Data').is_dir():
        root = root / 'Contents/Resources/Data'
    dll = root / 'Managed/Assembly-CSharp.dll'
    if not dll.is_file() or hashlib.sha256(dll.read_bytes()).hexdigest() not in BUILDS:
        parser.error('Expected the audited Spark 0.4 Mono assembly. No catalog was written.')
    from UnityPy.helpers.TypeTreeGenerator import TypeTreeGenerator

    # Version string in the v22 serialized file metadata, as checked by sid_export.
    with (root / 'level2').open('rb') as f:
        f.seek(48)
        version = f.read(64).split(b'\0', 1)[0].decode('ascii')
    generator = TypeTreeGenerator(version)
    generator.load_local_dll_folder(str(root / 'Managed'))
    places = json.loads((DATA / 'places.json').read_text())['poi']
    known = json.loads((DATA / 'item-names.json').read_text())['en']
    catalog = [tier_items(root, i, rows, known, generator) for i, rows in enumerate(places, 1)]
    if not any(catalog):
        parser.error('No authored item lists resolved. Existing catalog retained.')
    tmp = args.out.with_suffix('.json.partial')
    tmp.write_text(json.dumps(catalog, separators=(',', ':')) + '\n')
    tmp.replace(args.out)


if __name__ == '__main__':
    main()
