# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy>=2,<3", "shapely>=2.1,<3", "scipy>=1.13,<2"]
# ///
"""Restore player interactions in the tier I secret room from the 0.4.0.2 scene index."""

import argparse
import json
import struct
from pathlib import Path

from build_interactions import CONTROLS
from build_lights import ROOT, actions, pointer, read_scene
from build_prefills import HOTFIX_0402

# The playable room shares its ancestor with the menu. Only accept these exact
# transforms under the verified branches, never a substring or bounding box.
# Transform -> (direct branch of Room_StartMenu, component, group, title, conditional)
CONSOLES = {211170: 1, 310302: 2, 323404: 3}
ROOM = {
    189884: (180503, 'GrillTransition', 5, 'Grate passage', 1),
    196001: (179471, 'DoorAction', 12, 'Door', 0),
    202930: (228564, 'SteelGate', 12, 'Grate', 0),
    211408: (228564, 'SwitchAction', 6, 'Switch', 0),
    328895: (179476, 'Note', 11, 'Note', 1),
    **{
        tid: (179476, 'AltarConsole', 21, f'Astral Collider console {number}', 0)
        for tid, number in CONSOLES.items()
    },
    333375: (179471, 'TextPlateAction', 21, CONTROLS['TextPlateAction'], 0),
}


def restore(folder: Path, places: dict, scene: dict, survey: dict):
    nodes, links, scripts, enabled, point, chain, _, objects = read_scene(
        folder, 1, assembly=HOTFIX_0402
    )
    rows = places['poi'][0]
    for tid, (branch, tag, group, title, conditional) in ROOM.items():
        path = list(chain(tid))
        if path[-4:] != [branch, 219839, 180795, 180464] or not enabled(tid):
            raise ValueError(f'Unexpected or inactive room branch at {tid}')
        _, name, _, _, components = nodes[tid]
        (component,) = [key for key, kind in components.items() if kind == tag]
        # AltarConsole has a script reference but no exported payload. Validate
        # the actual action of the enabled ObjectInteraction on the console.
        if tag == 'AltarConsole':
            # Use the scene's console number. It does not imply an activation order.
            if 215185 not in path or name != f'Altar_Console_{CONSOLES[tid]}':
                raise ValueError(f'Unexpected altar console at {tid}')
        else:
            raw = links[component]
            if not raw[12] or objects[pointer(raw, 0)] != tid:
                raise ValueError(f'Inactive or mismatched {tag} at {tid}')
            if tag == 'Note':
                note = 'n' + str(struct.unpack_from('<i', raw, -32)[0])
                if note != 'n1016' or name != 'Level1_Sith_ColliderWatcher_note':
                    raise ValueError('Unexpected collider record')
                survey['notes'][str(tid)] = note
            elif tag == 'GrillTransition' and struct.unpack_from('<iq', raw, 48) != (0, 0):
                raise ValueError('Expected a grate paired during game generation')
            elif tag == 'SwitchAction' and scripts['SteelGate'][pointer(raw, 32)] != 202930:
                raise ValueError('Unexpected gate linked to the switch')

        if tag != 'SteelGate':
            (owner,) = [key for key, kind in components.items() if kind == 'ObjectInteraction']
            data = links[owner]
            refs = actions(data)
            if (
                not data[12]
                or objects[pointer(data, 0)] != tid
                or refs != ([] if tag == 'Note' else [component])
            ):
                raise ValueError(f'Unexpected interactions at {tid}')
            check = pointer(data, 68 + 12 * len(refs))
            if check:
                scene['anchors'][str(tid)] = point(check)[:3]
        # Keep existing marker indices stable when adding the missing records.
        target = scene['points'] if group == 21 else rows
        row = [group, *point(tid)[:3], title, conditional, 1, tag, title if group == 21 else name, tid]
        prior = [r for r in rows + scene['points'] if r[9] == tid]
        if tag == 'AltarConsole' and len(prior) == 1:
            # Refresh only the two generated labels, retaining all identity checks.
            prior[0][4] = prior[0][8] = title
        if prior and prior != [row]:
            raise ValueError(f'Conflicting marker at {tid}')
        if not prior:
            target.append(row)

    gate = [211408, 'opens', 202930]
    if gate not in scene['links']:
        scene['links'].append(gate)
    if any(189884 in edge for edge in scene['links']):
        raise ValueError('A random grate cannot have a fixed destination')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder', type=Path)
    args = parser.parse_args()
    files = ['places.json', 'interactions.json', 'survey-1.json']
    paths = [ROOT / name for name in files]
    places, interactions, survey = [json.loads(path.read_text()) for path in paths]
    restore(args.folder, places, interactions[0], survey)
    for path, data in zip(paths, [places, interactions, survey], strict=True):
        if data == json.loads(path.read_text()):
            continue
        temp = path.with_suffix('.tmp')
        temp.write_text(
            json.dumps(
                data,
                ensure_ascii=False,
                indent=2 if data is places else None,
                separators=(',', ': ' if data is places else ':'),
            )
            + '\n'
        )
        temp.replace(path)


if __name__ == '__main__':
    main()
