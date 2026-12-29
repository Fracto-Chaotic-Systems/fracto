"""Adds shapes solved since to a kit that has the hands already: their turns to `hands.shapes`, and the handles they close around to
`hands.handles`: for each side `at`, the middle of the grip from the wrist, in meters of the kit's hand, `way`, along the handle to
the side of the thumb, both on the hand at rest; and `radius`. Skin and joints of the kit are not touched.

    KIT=<kit folder> HANDS_WORK=<folder> python add_shape.py grip"""
import json,os,pickle,sys
import numpy as np
from scipy.spatial.transform import Rotation as Ro
PARTS=[f'{f}_0{i}' for f in('thumb','index','middle','ring','pinky') for i in(1,2,3)]
F=os.path.join(os.environ['KIT'],'kit.json');WORK=os.environ.get('HANDS_WORK','hands_work')
kit=json.load(open(F,encoding='utf-8'));po=pickle.load(open(WORK+'/poses.pkl','rb'));hs=pickle.load(open(WORK+'/handles.pkl','rb'))
row=lambda a:[round(float(x),5) for x in a]
for name in sys.argv[1:]:
  q=Ro.from_matrix(po[name][0]).as_quat();shape=kit['hands']['shapes'][name]={}
  for s in 'rl':
    p=q*([1,1,1,1] if s=='r' else [1,-1,-1,1]);p=p*np.where(p[:,3:]<0,-1,1);shape[s]={n:row(p[i]) for i,n in enumerate(PARTS)}
  if name in hs:
    h=hs[name];M=lambda s:np.array([1 if s=='r' else -1,1,1])
    kit['hands'].setdefault('handles',{})[name]={'radius':h['radius'],**{s:{'at':row(h['at']*M(s)),'way':row(h['way']*M(s))} for s in 'rl'}}
with open(F,'w',encoding='utf-8',newline='\n') as f: json.dump(kit,f,separators=(',',':'))
print('now:',list(kit['hands']['shapes']),kit['hands'].get('handles'))
