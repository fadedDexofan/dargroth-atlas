# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["numpy>=2,<3", "shapely>=2.1,<3"]
# ///
"""The measured late-game landing must survive imperfect input from the generic survey."""

import json
import sys
from pathlib import Path

import shapely as sh

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from build_contours import area, barracks, barracks_materials
from build_survey import ROOT, lid_indices, rings


def lid_area(survey, source, index):
    points = [
        (x / 100, z / 100)
        for ring in survey[source]
        for x, z in zip(ring[::2], ring[1::2], strict=True)
    ]
    order = survey[index]
    assert len(order) % 3 == 0
    return sh.union_all(
        [
            sh.Polygon([points[i] for i in order[start : start + 3]])
            for start in range(0, len(order), 3)
        ],
        grid_size=0.01,
    )


def material_order():
    source = {
        'library:20': ['MAT_Rocks_NoCut'],
        'library:30': ['MAT_PlinthGrill_056ATL_TileBronza_NoCut'],
        'library:40': ['MAT_Wall_201ATL_NoCut'],
    }
    assert barracks_materials(source) == (0, 1, 2)
    assert barracks_materials({'other:10': ['Unrelated floor'], **source}) == (0, 1, 2)
    assert barracks_materials({'earlier:10': ['Unrelated floor'], **source}) == (1, 2, 3)


def main():
    material_order()
    geo = json.loads((ROOT / 'geometry-1.json').read_text())
    survey = json.loads((ROOT / 'survey-1.json').read_text())
    room = sh.box(217.5, 336.5, 221.5, 348.5)
    floor, walls = (area(survey[key]) for key in ('tiles', 'walls'))
    # Recreate the class of .3 input: partial landing and a generic wall
    # volume that extends into its walkable area.
    partial_floor = floor.difference(sh.box(220.0, 343.2, 221.5, 343.5))
    crossing_wall = sh.box(219.5, 348.3, 219.65, 348.65)
    excess_wall = sh.union_all([walls, sh.box(218.4, 342.0, 219.6, 342.5), crossing_wall])
    for key, lids, shape in [('tiles', 'deck', partial_floor), ('walls', 'caps', excess_wall)]:
        survey[key] = list(rings(shape))
        survey[lids] = lid_indices(survey[key])

    # An already serialized small platform is not a new noise polygon.
    small_platform = sh.box(301, 400, 301.2, 400.2)
    assert area(survey['tiles']).disjoint(small_platform)
    survey['tiles'].extend(rings(small_platform, min_area=0))
    survey['deck'] = lid_indices(survey['tiles'])

    outside_before = [
        sh.difference(area(survey[key]), room, grid_size=0.01) for key in ('tiles', 'walls')
    ]
    barracks(geo, survey)
    actual_floor, actual_walls = (area(survey[key]) for key in ('tiles', 'walls'))
    assert actual_floor.intersection(room).equals(room), 'landing floor must cover the measured room'
    assert actual_walls.intersection(room).symmetric_difference(walls.intersection(room)).area == 0, (
        'generic walls must not survive over the play area in the measured room'
    )
    for unchanged, surface in zip(outside_before, (actual_floor, actual_walls), strict=True):
        assert sh.difference(surface, room, grid_size=0.01).equals(unchanged), (
            'preserve the surrounding survey'
        )
    assert actual_floor.covers(small_platform), 'preserve previously serialized small platforms'
    assert actual_walls.covers(crossing_wall.difference(room)), 'retain the narrow wall across the seam'
    deck = lid_area(survey, 'tiles', 'deck')
    caps = lid_area(survey, 'walls', 'caps')
    assert deck.intersection(room).equals(room), (
        'publish the measured landing as rendered floor triangles'
    )
    assert caps.intersection(room).equals(actual_walls.intersection(room)), (
        'publish measured rendered wall caps'
    )
    assert caps.covers(crossing_wall.difference(room)), 'keep caps on the cross-boundary wall'
    assert deck.covers(small_platform), 'keep triangles on the unrelated small platform'
    assert not deck.covers(sh.Point(219.5, 330.5)), 'do not fill the chasm'
    once = json.dumps(survey)
    barracks(geo, survey)
    assert json.dumps(survey) == once, 'the scoped repair must be idempotent'


if __name__ == '__main__':
    main()
