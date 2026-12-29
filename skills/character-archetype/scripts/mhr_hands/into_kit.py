"""Step 4. Writes the hands into the kit: `hands`, the skin and joints at rest, the weights; hair of the skin goes along."""
import os,sys,pickle,numpy as np
from scipy.spatial.transform import Rotation as Ro
sys.path.insert(0,os.path.join(os.path.dirname(os.path.abspath(__file__)),'..'));import refit_skin as RS
PARTS=['hand']+[f'{f}_0{i}' for f in('thumb','index','middle','ring','pinky') for i in(1,2,3)]
F=os.environ['KIT'];WORK=os.environ.get('HANDS_WORK','hands_work');kit=RS.read(F);o=pickle.load(open(WORK+'/lay.pkl','rb'));po=pickle.load(open(WORK+'/poses.pkl','rb'))
if 'hands' in kit: sys.exit('This kit has these hands already')
B=kit['parts']['body'];n=B['count'];names=[j['name'] for j in kit['skeleton']]
pos=RS.numbers(B['position']).reshape(-1,3).copy();J=B['joints'][0].reshape(n,4).copy();W=B['weights'][0].reshape(n,4).copy()
def sideways(d,X):
  """A broad hand is broader, but its palm no fuller: fingertips lying on it would sink in."""
  long=X[2,0]/np.linalg.norm(X[2,0]);a=X[1,0]-X[4,0];a-=long*(a@long);a/=np.linalg.norm(a);n=np.cross(a,long)
  return d-np.outer(d@n,n)
sides={};pos0=pos.copy()
for s in 'rl':
  h=o[s];M=h['M'];on=h['on'];w=h['wrist']*M
  place=h['new']*M;keep=h['blend']>0
  pos[on]=np.where(keep[:,None],h['blend'][:,None]*(place+w)+(1-h['blend'][:,None])*pos[on],pos[on])
  ids=np.array([names.index(f'{p}_{s}') for p in PARTS]);tot=h['own'].sum(1)
  for k,v in enumerate(on):
    full=np.zeros(len(names));np.add.at(full,J[v].astype(int),W[v]/255.);full[ids]=0
    full[ids]=h['w'][k]*tot[k] if h['blend'][k]>0 else h['own'][k]
    if 0<h['blend'][k]<1: full[ids]=h['blend'][k]*h['w'][k]*tot[k]+(1-h['blend'][k])*h['own'][k]
    t=np.argsort(-full)[:4];x=full[t]/full[t].sum()*255;r=np.floor(x).astype(int);r[np.argsort(-(x-r))[:255-r.sum()]]+=1;J[v]=t;W[v]=r
  X=h['X']*M;joints={}
  for i,f in enumerate(('thumb','index','middle','ring','pinky')):
    for k in range(3):
      jn=kit['skeleton'][names.index(f'{f}_0{k+1}_{s}')];jn['head']=(w+X[i,k]).round(6).tolist();jn['tail']=(w+X[i,k+1]).round(6).tolist();joints[f'{f}_0{k+1}']=X[i,k].round(6).tolist()
  u=np.nonzero(keep)[0];q=lambda a,st:(np.round(a/st).astype(np.int16).reshape(-1),st)
  sides[s]={'points':(on[u].astype(np.uint16),None),'place':q(place[u],1e-5),'broad':q((sideways(h['shapes']['broad'],h['X'])*M)[u],1e-6),'much':(np.round(h['blend'][u]*255).astype(np.uint8),None),'joints':joints}
shapes={}
for nm,(Q,_) in po.items():
  shapes[nm]={}
  for s in 'rl':
    q=Ro.from_matrix(Q).as_quat()
    if s=='l': q=q*[1,-1,-1,1]
    q*=np.where(q[:,3:]<0,-1,1);shapes[nm][s]={p:q[i].round(5).tolist() for i,p in enumerate(PARTS[1:])}
kit['hands']={'from':'MHR (Momentum Human Rig), Meta, Apache License 2.0; fitted by Claude Opus 5.6 (claude-opus-5-6), 2026-12-28','sides':sides,'shapes':shapes}
for nm,p in kit['parts'].items():
  if 'root' in p:
    rt=p['root'][0].astype(int);by=(pos-pos0)[rt];hit=np.linalg.norm(by,axis=1)>1e-6;print(nm,'strand points moved',hit.sum(),'of',len(rt),'own joints','joints' in p,p['position'][0].dtype)
    if hit.any():
      a=RS.numbers(p['position']).reshape(-1,3)+by;p['position']=(a.astype(np.float32).reshape(-1),None)
      if 'joints' in p:
        for key,src in(('joints',J),('weights',W)):
          z=p[key][0].reshape(-1,4).copy();z[hit]=src[rt[hit]];p[key]=(z.astype(np.uint8).reshape(-1),None)
B['position']=(pos.astype(np.float32).reshape(-1),None);B['joints']=(J.astype(np.uint8).reshape(-1),None);B['weights']=(W.astype(np.uint8).reshape(-1),None)
RS.save(F,kit);print(os.path.getsize(F+'/kit.bin'),os.path.getsize(F+'/kit.json'),np.abs(Q[0]).max())
