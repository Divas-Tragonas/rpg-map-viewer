"""python -m unittest test_build_weapons — lectura dels fitxers d'estadístiques de BG3 (sense el joc)."""
import os, tempfile, unittest

os.environ.setdefault('DIVAS_WORK', tempfile.mkdtemp())
os.makedirs(os.path.join(os.environ['DIVAS_WORK'], 'index'), exist_ok=True)   # resolve.py obre els índexs en importar-se
import build_weapons as bw  # noqa: E402

WEAPON = '''new entry "WPN_Scimitar"
type "Weapon"
data "RootTemplate" "868217db"
data "Damage" "1d6"

new entry "WPN_Goblin_Scimitar"
type "Weapon"
using "WPN_Scimitar"
data "RootTemplate" "288356cc"

new entry "WPN_Goblin_Scimitar_Plain"
type "Weapon"
using "WPN_Goblin_Scimitar"
'''
EQUIP = '''new equipment "EQP_Goblin_Scimitar"
add initialweaponset "Melee"
add equipmentgroup
add equipment entry "WPN_Goblin_Scimitar"
add equipmentgroup
add equipment entry "ARM_Goblin_Shield"
'''


class Stats(unittest.TestCase):
    def file(self, text):
        f = tempfile.NamedTemporaryFile('w', suffix='.txt', delete=False, encoding='utf-8')
        f.write(text); f.close()
        return f.name

    def test_herencia(self):
        e = bw.parse_entries([self.file(WEAPON)])
        self.assertEqual(bw.field(e, 'WPN_Goblin_Scimitar', 'RootTemplate'), '288356cc')
        self.assertEqual(bw.field(e, 'WPN_Goblin_Scimitar_Plain', 'RootTemplate'), '288356cc')   # heretat
        self.assertEqual(bw.field(e, 'WPN_Goblin_Scimitar_Plain', 'Damage'), '1d6')

    def test_equip(self):
        q = bw.parse_equipment([self.file(EQUIP)])
        self.assertEqual(q['EQP_Goblin_Scimitar']['items'], ['WPN_Goblin_Scimitar', 'ARM_Goblin_Shield'])
        self.assertEqual(q['EQP_Goblin_Scimitar']['weaponset'], 'Melee')

    def test_tipus(self):
        self.assertEqual(bw.KIND['Scimitar'], 'cimitarra')
        self.assertTrue(set(bw.BASE) <= set(bw.KIND.values()))



class SheathMatrix(unittest.TestCase):
    """L'arma enfundada: el node Dummy_Sheath de l'arma ha de caure sobre l'os (matriu = inversa de la del node)."""
    def test_inversa(self):
        m = bw._quat_mat([0.1, -0.2, 0.3], [0.2, 0.3, -0.1, 0.927362], [1, 1, 1])
        inv = bw._inv_rigid(m)
        ident = bw._mul(m, inv)
        for r in range(4):
            for c in range(4):
                self.assertAlmostEqual(ident[r][c], 1.0 if r == c else 0.0, places=5)

    def test_node_glb(self):
        import json, struct, tempfile
        js = json.dumps({'nodes': [{'name': 'Root', 'children': [1]}, {'name': 'Dummy_Sheath', 'translation': [0, 0.015, -0.1]}]}).encode()
        js += b' ' * (-len(js) % 4)
        f = tempfile.NamedTemporaryFile(suffix='.glb', delete=False)
        f.write(struct.pack('<III', 0x46546C67, 2, 20 + len(js)) + struct.pack('<II', len(js), 0x4E4F534A) + js)
        f.close()
        e = bw.attach(f.name, 'Dummy_Sheath_Upper_R', 'Dummy_Sheath')
        self.assertEqual(e['os'], 'Dummy_Sheath_Upper_R')
        self.assertEqual(e['matriu'][12:15], [0, -0.015, 0.1])

if __name__ == '__main__':
    unittest.main()
