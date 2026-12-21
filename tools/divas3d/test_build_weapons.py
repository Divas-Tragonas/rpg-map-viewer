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


if __name__ == '__main__':
    unittest.main()
