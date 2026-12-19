"""Tests del preflight (lògica pura). El preflight és Python, com la resta del pipeline, així que
els tests són de `unittest` i no de Vitest.  Ús:  python -m unittest test_preflight  (des d'aquí)."""
import os
import tempfile
import unittest

import preflight as pf


class CellHoles(unittest.TestCase):
    def test_buides_interrogant_i_estat(self):
        rows = [{'id': 'a', 'rig': '', 'nom': '?', 'estat': 'fet'}, {'id': 'b', 'rig': 'R', 'nom': 'x', 'estat': 'verificat'}]
        h = pf.cell_holes('models', rows)
        cols = sorted((k, c) for _, k, c, _ in h)
        self.assertEqual(cols, [('a', 'estat'), ('a', 'nom'), ('a', 'rig')])

    def test_bloquejat_i_opcionals(self):
        rows = [{'id': 'a', 'notes': '', 'estat': 'bloquejat'}]
        self.assertEqual(pf.cell_holes('models', rows), [])

    def test_clau_animacions(self):
        h = pf.cell_holes('animations', [{'rig': 'W', 'slot': 'idle', 'clip_glb': '', 'estat': 'verificat'}])
        self.assertEqual(h[0][1], 'W/idle')


class RefHoles(unittest.TestCase):
    def sheets(self):
        return {
            'rigs': [{'id': 'W'}], 'materials': [{'id': 'm1'}],
            'models': [{'id': 'wolf', 'rig': 'W', 'materials': ['m1']}],
            'animations': [{'rig': 'W', 'slot': 'idle'}, {'rig': 'W', 'slot': 'hit'}],
            'bestiary-map': [{'clau_app': 'wolf', 'model': 'wolf'}, {'clau_app': 'x', 'model': 'cap'}],
            'events': [{'esdeveniment': 'e', 'slot': 'idle|hit'}, {'esdeveniment': 'inv', 'slot': 'cap'}],
        }

    def test_net(self):
        self.assertEqual(pf.ref_holes(self.sheets()), [])

    def test_trencades(self):
        s = self.sheets()
        s['models'][0]['rig'] = 'NO'
        s['models'][0]['materials'] = ['m1', 'm2']
        s['bestiary-map'][0]['model'] = 'ghost'
        s['events'][0]['slot'] = 'idle|dodge'
        probs = sorted(c for _, _, c, _ in pf.ref_holes(s))
        # L'esquelet «NO» tampoc té files d'animació: idle i dodge surten com a forats.
        self.assertEqual(probs, ['materials', 'model', 'rig', 'slot', 'slot'])
        s['models'][0]['rig'] = 'W'
        self.assertIn('slot', [c for _, _, c, _ in pf.ref_holes(s)])


class FileHoles(unittest.TestCase):
    def test_fitxers(self):
        with tempfile.TemporaryDirectory() as d:
            os.makedirs(os.path.join(d, 'models'))
            open(os.path.join(d, 'models', 'a.glb'), 'w').close()
            s = {'models': [{'id': 'a', 'glb_hi': 'models/a.glb', 'glb_lo': 'models/b.glb', 'miniatura': 'cap'}]}
            h = pf.file_holes(s, d, d)
            self.assertEqual([(c, p) for _, _, c, p in h], [('glb_lo', 'no existeix: models/b.glb')])


class Run(unittest.TestCase):
    def test_full_absent(self):
        h = pf.run({}, ['maps'], '.', '.')
        self.assertEqual(h, [('maps', '-', '-', 'el full no existeix')])


if __name__ == '__main__':
    unittest.main()
