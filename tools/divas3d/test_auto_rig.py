"""python -m unittest test_auto_rig — game_clips (AnimationWaterfall → clips) amb un banks.sqlite fals."""
import json, os, sqlite3, tempfile, unittest

os.environ.setdefault('DIVAS_WORK', tempfile.mkdtemp())
os.makedirs(os.path.join(os.environ['DIVAS_WORK'], 'index'), exist_ok=True)
import auto_rig  # noqa: E402
from divas3d_config import INDEX  # noqa: E402
if not INDEX.startswith(tempfile.gettempdir()):
    raise SystemExit('aquestes proves escriuen un banks.sqlite fals: cal DIVAS_WORK a una carpeta temporal')

U = lambda n: f'{n:08x}-0000-0000-0000-000000000000'
S = lambda v: {'type': 'FixedString', 'value': v}


class GameClips(unittest.TestCase):
    def setUp(self):
        db = sqlite3.connect(os.path.join(INDEX, 'banks.sqlite'))
        db.execute('DROP TABLE IF EXISTS res')
        db.execute('CREATE TABLE res(id TEXT, bank TEXT, name TEXT, src TEXT, json TEXT)')
        add = lambda i, b, n, j: db.execute('INSERT INTO res VALUES (?,?,?,?,?)', (i, b, n, '', json.dumps(j)))
        add(U(1), 'VisualBank', 'GOB_M_Base', {'AnimationWaterfall': [{'Object': [S(U(10)), S(U(11)), S(U(12))]}],
                                               'AnimationSetOverrides': [{'Object': [{'AnimationSet': S(U(13))}]}]})
        anim = lambda *ids: {'AnimationBank': [{'AnimationSubSets': [{'Object': [{'Animation': [{'Object': [
            {'MapKey': S(U(900 + k)), 'ID': S(i)} for k, i in enumerate(ids)]}]}]}]}]}
        add(U(10), 'AnimationSetBank', 'GOB_M_Base', anim(U(100), U(101)))
        add(U(11), 'AnimationSetBank', 'GOB_M_CINE_Base', anim(U(102)))
        add(U(12), 'AnimationSetBank', 'HUM_M_Base', anim(U(103), U(100)))
        add(U(13), 'AnimationSetBank', 'GOB_M_AnimO_Mug', anim(U(104)))
        for i, f in ((100, 'GOB_M_Rig_DFLT_IDLE_Still_Peace_01'), (101, 'GOB_M_Rig_DFLT_DIE_Physical_Stationary_Front_01'),
                     (102, 'GOB_M_Rig_SCENE_Cine_Death'), (103, 'HUM_M_Rig_DFLT_REAC_Dodge_F_01'),
                     (104, 'GOB_M_Rig_IDLE_Mug')):
            add(U(i), 'AnimationBank', f, {'SourceFile': S(f'Public/X/_Anims/{f}.GR2')})
        db.commit()

    def test_cascada(self):
        g = auto_rig.game_clips('GOB_M')
        self.assertIn('GOB_M_Rig_DFLT_IDLE_Still_Peace_01', g)
        self.assertIn('HUM_M_Rig_DFLT_REAC_Dodge_F_01', g)          # cau a HUM_M_Base
        self.assertIn('GOB_M_Rig_IDLE_Mug', g)                       # AnimationSetOverrides
        self.assertNotIn('GOB_M_Rig_SCENE_Cine_Death', g)            # conjunt de cinemàtica fora
        self.assertEqual(g['GOB_M_Rig_DFLT_IDLE_Still_Peace_01'][0], 0)   # el primer conjunt guanya

    def test_sense_visual(self):
        self.assertEqual(auto_rig.game_clips('XXX'), {})


if __name__ == '__main__':
    unittest.main()
