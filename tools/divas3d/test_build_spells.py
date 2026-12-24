"""python -m unittest test_build_spells — qui porta l'estat de cada conjur, llegit de les funcions de l'Stats, i com vola un projectil
(sense el joc)."""
import os, tempfile, unittest

os.environ.setdefault('DIVAS_WORK', tempfile.mkdtemp())
os.makedirs(os.path.join(os.environ['DIVAS_WORK'], 'index'), exist_ok=True)   # resolve.py obre els índexs en importar-se
import build_spells as bs  # noqa: E402

# textos del joc (Stats/Generated/Data/Spell_*.txt)
E = {
    'Target_Light': {'TargetConditions': 'Item() or HasWeaponInMainHand()', 'TooltipStatusApply': 'ApplyStatus(LIGHT,100,-1)',
                     'SpellSuccess': 'AI_IGNORE:IF(Item()):ApplyStatus(LIGHT,100,20);IF(not Item()):ApplyEquipmentStatus(MainHand,LIGHT,100,-1);'
                                     'AI_ONLY:CAST:ApplyStatus(SELF, AI_STATUS_FAKE,100,10);'},
    'Target_MinorIllusion': {'TooltipStatusApply': 'ApplyStatus(MINOR_ILLUSION,100,10)',
                             'SpellProperties': "GROUND:Summon(a4d03902-0382-4f88-866d-3bb2225a69a3, 10,,,'MinorIllusionStack',MINOR_ILLUSION)"},
    'Target_MageHand': {'SpellProperties': "GROUND:IF(not HasPassive('MageHandLegerdemain', context.Source)):Summon(eddf2b83-21d3-4d6f-b958-c30f00dbbb92, 10,,,,"
                                           'UNSUMMON_ABLE_MAGEHAND,SHADOWCURSE_SUMMON_CHECK);'
                                           "GROUND:IF(HasPassive('MageHandLegerdemain', context.Source)):Summon(eddf2b83-21d3-4d6f-b958-c30f00dbbb92, 10,,,,"
                                           'INVISIBLE,UNSUMMON_ABLE_MAGEHAND,SHADOWCURSE_SUMMON_CHECK);'},
    'Zone_BreathWeapon_Fire_Cone': {'SpellProperties': 'GROUND:SurfaceChange(Ignite);GROUND:SurfaceChange(Melt);TARGET:IF(Item()):ApplyStatus(BURNING,100,2)'},
    'Shout_FrightfulPresence_Dragon': {'SpellSuccess': 'ApplyStatus(FEARED,100,2);',
                                       'TargetConditions': "Enemy() and not Dead() and not Tagged('HIT_PROXY') and not Self()"},
    'Shout_Thaumaturgy': {'SpellProperties': 'ApplyStatus(THAUMATURGY,100,10)', 'TargetConditions': 'Self()'},
    'Shout_Shield_Wizard': {'TooltipStatusApply': 'ApplyStatus(SHIELD,100,-1)', 'TargetConditions': 'Self()'},
    'Target_Invisibility': {'SpellProperties': 'AI_IGNORE:ApplyStatus(INVISIBILITY,100,10);AI_ONLY:ApplyStatus(INVISIBILITY,100,2)'},
    'Projectile_GuidingBolt': {'SpellSuccess': 'DealDamage(4d6,Radiant,Magical); ApplyStatus(GUIDING_BOLT, 100, 2)'},
    'Target_ConfusionRay_Spectator': {'SpellProperties': 'IF(not Player(context.Source)):ApplyStatus(SELF,AI_HELPER_EXTRAATTACK,100,1);'
                                                         'CastOffhand[GROUND:DealDamage(OffhandMeleeWeapon, OffhandMeleeWeaponDamageType);GROUND:ExecuteWeaponFunctors(OffHand)]',
                                      'SpellSuccess': 'ApplyStatus(CONFUSION_RAY,100,2)'},
    'Target_Light_Fill': {'using': 'Target_Light'},
}


class Estats(unittest.TestCase):
    def qui(self, entry):
        return bs.applied_statuses(E, entry)

    def test_light_encen_l_arma(self):
        self.assertEqual(self.qui('Target_Light'), [('LIGHT', 'arma')])
        self.assertEqual(self.qui('Target_Light_Fill'), [('LIGHT', 'arma')])   # heretat

    def test_els_estats_d_una_invocacio_son_de_l_invocat(self):
        self.assertEqual(self.qui('Target_MinorIllusion'), [('MINOR_ILLUSION', 'invocat')])
        self.assertEqual(self.qui('Target_MageHand'), [('UNSUMMON_ABLE_MAGEHAND', 'invocat'), ('SHADOWCURSE_SUMMON_CHECK', 'invocat')])   # sense l'aptitud

    def test_l_ale_de_foc_no_encen_criatures(self):
        self.assertEqual(self.qui('Zone_BreathWeapon_Fire_Cone'), [])

    def test_crits(self):
        self.assertEqual(self.qui('Shout_FrightfulPresence_Dragon'), [('FEARED', 'diana')])   # enemics al voltant
        self.assertEqual(self.qui('Shout_Thaumaturgy'), [('THAUMATURGY', 'llancador')])
        self.assertEqual(self.qui('Shout_Shield_Wizard'), [('SHIELD', 'llancador')])   # només a la descripció

    def test_diana(self):
        self.assertEqual(self.qui('Target_Invisibility'), [('INVISIBILITY', 'diana')])   # sense la de la IA
        self.assertEqual(self.qui('Projectile_GuidingBolt'), [('GUIDING_BOLT', 'diana')])
        self.assertEqual(self.qui('Target_ConfusionRay_Spectator'), [('AI_HELPER_EXTRAATTACK', 'llancador'), ('CONFUSION_RAY', 'diana')])

    def test_el_primer_que_te_efecte(self):
        S = {'CONFUSION_RAY': {'StatusEffect': 'guid'}}
        self.assertEqual(bs.spell_status(E, S, 'Target_ConfusionRay_Spectator'), ('CONFUSION_RAY', 'guid', 'diana'))
        self.assertEqual(bs.spell_status(E, S, 'Target_Light'), (None, None, None))


class Projectils(unittest.TestCase):
    def test_camps_de_vol_amb_els_heretats(self):
        T = {'mare': {'MapKey': 'mare', 'InitialSpeed': 45, 'DetachBeam': True, 'CastBone': 'Dummy_CastFX', 'OffsetMax_Bezier3': '0 3', 'Icon': 'x'},
             'filla': {'MapKey': 'filla', 'ParentTemplateId': 'mare', 'DetachBeam': False, 'BeamFX': 'VFX_Raig', 'TrailFX': '', 'Icon': 'y'}}
        self.assertEqual(bs.flight_fields(T, 'filla'),
                         {'DetachBeam': False, 'BeamFX': 'VFX_Raig', 'InitialSpeed': 45, 'CastBone': 'Dummy_CastFX', 'OffsetMax_Bezier3': '0 3'})
        self.assertEqual(bs.flight_fields(T, 'no_hi_es'), {})
        T['mare']['ParentTemplateId'] = 'filla'   # un cicle no l'encalla
        self.assertEqual(bs.flight_fields(T, 'filla')['InitialSpeed'], 45)


if __name__ == '__main__':
    unittest.main()
