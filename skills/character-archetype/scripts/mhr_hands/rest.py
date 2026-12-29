"""Step 1. MHR's hand in the pose of the docents' hand at rest"""
import gzip,json,os,pickle,sys
from model import *
KIT=os.environ['KIT'];WORK=os.environ.get('HANDS_WORK','hands_work');os.makedirs(WORK,exist_ok=True)
K=KIT+'/';d=json.load(open(K+'kit.json'))
if 'hands' in d: sys.exit('This kit has these hands already: take the one from before (git), or they drift')
b=gzip.decompress(open(K+'kit.bin','rb').read())
TT=dict(f32='f4',i16='i2',u16='u2',u8='u1',u32='u4')
def rb(x): a=np.frombuffer(b,'<'+TT[x[2]],x[1],x[0]);return a*(x[3] if len(x)>3 else 1)
B=d['parts']['body'];names=[s['name'] for s in d['skeleton']];sk={s['name']:s for s in d['skeleton']}
P=rb(B['position']).reshape(-1,3).astype(float);JJ=rb(B['joints']).reshape(-1,4).astype(int);WW=rb(B['weights']).reshape(-1,4)/255.
src=rb(B['source']).astype(int);TRI=src[rb(B['index']).astype(int)].reshape(-1,3);TRI=TRI[(TRI[:,0]!=TRI[:,1])&(TRI[:,1]!=TRI[:,2])&(TRI[:,0]!=TRI[:,2])]
nail=rb(B['masks']['nails']).astype(float);nail/=nail.max()
PARTS=['hand']+[f'{f}_0{i}' for f in FN for i in(1,2,3)]
MJ={'hand':['r_wrist','r_pinky0','r_thumb0'],**{f'{f}_0{i}':[f'r_{f}{i}']+([f'r_{f}_null'] if i==3 else []) for f in FN for i in(1,2,3)}}
def rq(q): # xyzw -> matrix
  x,y,z,w=q/q.norm();return torch.stack([torch.stack([1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)]),torch.stack([2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)]),torch.stack([2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)])])
def fit_rest(side,idc,sc,it=1500):
  M=np.array([1 if side=='r' else -1,1,1.])
  hd_=lambda a,b='head':torch.tensor(np.array(sk[f'{a}_{side}'][b])*M,dtype=torch.float)*100
  w=hd_('hand');tg=[];
  for f in FN:
    p=[hd_(f'{f}_0{i}') for i in(1,2,3)]+[hd_(f'{f}_03','tail')];tg.append(torch.stack(p)-w)
  tg=torch.stack(tg) # 5x4
  dirs=tg[:,1:]-tg[:,:-1];dirs=dirs/dirs.norm(dim=2,keepdim=True)
  q=Z(27).requires_grad_();r=torch.tensor([0.,0,0,1.]);r.requires_grad_();ls=torch.zeros(1,requires_grad=True);t=torch.zeros(3,requires_grad=True)
  ids=torch.tensor([[J.index(f'r_{f}{i}') for i in(1,2,3)]+[J.index(f'r_{f}_null')] for f in FN]);wi=J.index('r_wrist')
  with torch.no_grad(): _,s=run(idc,sc,Z(27))
  A=(s[ids][1:,0,:3]-s[wi,:3]);Bq=tg[1:,0]
  A3=torch.cat([A,s[ids][1:,2,:3]-s[wi,:3]]);B3=torch.cat([Bq,tg[1:,2]]);u,_,vt=torch.linalg.svd(A3.T@B3);R0=vt.T@torch.diag(torch.tensor([1,1,torch.det(vt.T@u.T)]))@u.T
  from scipy.spatial.transform import Rotation as Ro
  r.data=torch.tensor(Ro.from_matrix(R0.numpy()).as_quat(),dtype=torch.float)
  # which way each nail faces: ours, and MHR's in the axes of the end joint
  def nrm(v,f):
    n_=np.cross(v[f[:,1]]-v[f[:,0]],v[f[:,2]]-v[f[:,0]]);o=np.zeros_like(v)
    for i in range(3): np.add.at(o,f[:,i],n_)
    return o
  Pm=P*M;NN=nrm(Pm,TRI if side=='r' else TRI[:,::-1]);faces_=[]
  for f in FN:
    k=names.index(f'{f}_03_{side}');on=((WW*(JJ==k)).sum(1)>.5)&(nail>.5);x=NN[on].sum(0);faces_.append(x/np.linalg.norm(x))
  faces_=torch.tensor(np.array(faces_),dtype=torch.float);back=[]
  for f in FN:
    qq=Z(27);qq[ix(f+'3_rz')]=.2
    with torch.no_grad(): _,s2=run(idc,sc,qq)
    e=J.index(f'r_{f}_null');dd=-(s2[e,:3]-s[e,:3]);back.append(rq(s[J.index(f'r_{f}3'),3:7]).T@(dd/dd.norm()))
  LO=torch.tensor(lo[hp],dtype=torch.float)*.95;HI=torch.tensor(hi[hp],dtype=torch.float)*.95
  opt=torch.optim.Adam([{'params':[q],'lr':.02},{'params':[r],'lr':.01},{'params':[ls],'lr':.01},{'params':[t],'lr':.03}])
  sch=torch.optim.lr_scheduler.CosineAnnealingLR(opt,it,1e-4)
  for i in range(it):
    opt.zero_grad();v,s=run(idc,sc,q);R=rq(r);S=torch.exp(ls);X=(s[ids][...,:3]-s[wi,:3])@R.T*S+t
    D=X[:,1:]-X[:,:-1];D=D/D.norm(dim=2,keepdim=True)
    E=40*((D-dirs)**2).sum()+.6*((X[1:,0]-tg[1:,0])**2).sum()+.3*((X[0,0]-tg[0,0])**2).sum()+.3*(t**2).sum()+.05*(q**2).sum()+60*(torch.relu(LO-q)**2+torch.relu(q-HI)**2).sum()
    nb=torch.stack([R@rq(s[J.index(f'r_{f}3'),3:7])@back[k] for k,f in enumerate(FN)]);E=E+4*((nb-faces_)**2).sum()
    E.backward();opt.step();sch.step()
  print('rest E',E.item())
  with torch.no_grad():
    v,s=run(idc,sc,q);R=rq(r);S=torch.exp(ls);V=(v-s[wi,:3])@R.T*S+t;X=(s[ids][...,:3]-s[wi,:3])@R.T*S+t
    D=X[:,1:]-X[:,:-1];D=D/D.norm(dim=2,keepdim=True)
    print(side,'scale %.3f'%S.item(),'knuckles off mm',((X[:,0]-tg[:,0]).norm(dim=1)*10).numpy().round(1),'directions off deg',torch.rad2deg(torch.acos((D*dirs).sum(2).clamp(-1,1))).numpy().round(1).tolist(),'nails off deg',torch.rad2deg(torch.acos((nb*faces_).sum(1).clamp(-1,1))).numpy().round(),'wrist',(t*10).numpy().round(1))
  return V.numpy()/100,X.numpy()/100,q.detach(),w.numpy()/100,R
if __name__=='__main__':
  res={}
  for nm,idc in(('base',idn(0,0,0,0,0)),('broad',idn(2,0,0,0,0))):
    res[nm]=fit_rest('r',idc,hd())
  pickle.dump(res,open(WORK+'/rest.pkl','wb'))
