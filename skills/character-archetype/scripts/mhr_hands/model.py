"""Meta's MHR (Momentum Human Rig, Apache License 2.0) as far as its right hand goes: points, faces, joints, limits, weights.

    pip install torch mhr scipy
    mhr-download-assets --lod 1     # in the folder from which the steps are started
"""
import torch,numpy as np
from mhr import MHR
m=MHR.from_files(device=torch.device("cpu"),lod=1)
r=np.load('assets/rig.npz');l=np.load('assets/lod1.npz')
J=[str(x) for x in r['joint_names']];P=[str(x) for x in r['parameter_names']]
lo=np.full(204,-9.);hi=np.full(204,9.)
for i,a,b in zip(r['limit_parameter_index'],r['limit_min'],r['limit_max']):
  if i<204: lo[i],hi[i]=max(lo[i],a),min(hi[i],b)
hp=[i for i in range(68,95)]  # what turns the joints of the right hand
W=l['skin_weights'];I=l['skin_indices'];F=l['faces']
wt=np.zeros((len(W),127));np.add.at(wt,(np.arange(len(W))[:,None].repeat(8,1),I),W)
hand=np.where(wt[:,41:65].sum(1)>.5)[0]
FN=['thumb','index','middle','ring','pinky']
seg=np.full(len(W),-1)
own={J.index('r_wrist'):0,J.index('r_pinky0'):0,J.index('r_wrist_twist'):0,J.index('r_thumb0'):0}
for k,f in enumerate(FN):
  for b in(1,2,3): own[J.index(f'r_{f}{b}')]=10*(k+1)+b
  own[J.index(f'r_{f}_null')]=10*(k+1)+3
seg[hand]=[own[41+j] for j in wt[hand][:,41:65].argmax(1)]
hf=F[(seg[F]>=0).all(1)]
def normals(v):
  a,b,c=v[Ft[:,0]],v[Ft[:,1]],v[Ft[:,2]];n=torch.linalg.cross(b-a,c-a,dim=1)
  o=torch.zeros_like(v)
  for i in range(3): o=o.index_add(0,Ft[:,i],n)
  return o/(o.norm(dim=1,keepdim=True)+1e-9)
Ft=torch.tensor(hf.astype(np.int64))
Z=torch.zeros
def run(idc,sc,q):
  p=sc.clone();p=p.index_put((torch.tensor(hp),),q);v,s=m(idc[None],p[None],Z(1,72));return v[0],s[0]
def hd(**k):
  d=Z(204)
  for a,b in k.items(): d[P.index('scale_r_'+a)]=b
  return d
def idn(*a): x=Z(45);x[40:45]=torch.tensor(a,dtype=torch.float);return x
ix=lambda n:hp.index(P.index('r_'+n))
