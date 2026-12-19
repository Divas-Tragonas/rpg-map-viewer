"""Rutes locals del pipeline Divas 3D. Es poden canviar amb variables d'entorn.
Res d'aquí apunta dins del repo: els assets del joc viuen fora (WORK)."""
import os

WORK = os.environ.get('DIVAS_WORK', r'D:\GAMES\DIVASRPG3D')
BG3_DATA = os.environ.get('BG3_DATA', r'E:\SteamLibrary\steamapps\common\Baldurs Gate 3\Data')
TOOLS = os.path.join(WORK, 'tools')
DIVINE = os.path.join(TOOLS, 'lslib', 'Packed', 'Tools', 'Divine.exe')
TEXCONV = os.path.join(TOOLS, 'texconv', 'texconv.exe')
BLENDER = os.path.join(TOOLS, 'blender-4.5.18-windows-x64', 'blender.exe')
EXTRACT = os.path.join(WORK, 'extract')
BUILD = os.path.join(WORK, 'build')
ASSETS = os.path.join(WORK, 'assets3d')
SHEETS = os.path.join(WORK, 'sheets')
EVIDENCE = os.path.join(WORK, 'evidence')
INDEX = os.path.join(WORK, 'index')
