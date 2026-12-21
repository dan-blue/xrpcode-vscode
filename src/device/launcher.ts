// Keep the persistent launcher and direct execution on the same cleanup path.
export function launcher(path: string, source?: string) {
  const name = JSON.stringify(path);
  const load =
    source === undefined
      ? `with open(${name}) as _src:
   _program=compile(_src.read(),${name},'exec')`
      : `_program=compile(${JSON.stringify(source)},${name},'exec')`;
  const flag =
    source === undefined
      ? `try:
 with open('/lib/ble/isrunning','r+b') as _flag:
  _skip=_flag.read(1)==b'\\x01'
  _flag.seek(0)
  _flag.write(b'\\x00')
except OSError:
 pass`
      : "";
  return `import os, sys, gc
try:
 import ble.blerepl
except ImportError:
 pass
_skip=False
${flag}
if not _skip:
 try:
  ${load}
  exec(_program,globals())
 except KeyboardInterrupt:
  print("Program stopped.")
 finally:
  import sys,gc
  sys.modules.pop('XRPLib.resetbot',None)
  try:
   import XRPLib.resetbot
  except ImportError:
   pass
  gc.collect()
`;
}
export const cleanup = `import sys,gc
for _mod in list(sys.modules):
 if not (_mod.startswith('XRPLib') or _mod.startswith('ble') or _mod.startswith('phew')) and getattr(sys.modules[_mod],'__file__',''):
  del sys.modules[_mod]
for _key in list(globals()):
 if not _key.startswith('__') and _key not in ('gc','sys'):
  del globals()[_key]
gc.collect()
`;
