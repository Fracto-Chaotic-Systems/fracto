"""Step 2. The docents' own skin of the hand, with its nails, laid on MHR's, and MHR's weights taken over."""
from scipy.spatial import cKDTree
import scipy.sparse as sp
from scipy.sparse.linalg import splu
from rest import *
res=pickle.load(open(WORK+'/rest.pkl','rb'))
Fh=hf # MHR hand faces
def closest_on(V,F,X,allow):
  """closest points on triangles, among those allowed; brute force by nearest 24 face centres."""
  C=V[F].mean(1);out=np.zeros_like(X);bf=np.zeros(len(X),int);bc=np.zeros((len(X),3))
  for lab in np.unique(allow[1]):
    on=allow[1]==lab;fs=np.where(allow[0](lab))[0];t=cKDTree(C[fs]);_,k=t.query(X[on],k=min(24,len(fs)));f=fs[k]
    p=X[on][:,None];a,b_,c=V[F[f][...,0]],V[F[f][...,1]],V[F[f][...,2]]
    e0,e1,v=b_-a,c-a,p-a;d00,d01,d11=(e0*e0).sum(-1),(e0*e1).sum(-1),(e1*e1).sum(-1);d20,d21=(v*e0).sum(-1),(v*e1).sum(-1);den=d00*d11-d01**2+1e-20
    s_=(d11*d20-d01*d21)/den;t_=(d00*d21-d01*d20)/den
    # clamp into the triangle, along its edges where outside
    best=np.full(s_.shape,np.inf);S,Tt=s_.copy(),t_.copy();ins=(s_>=0)&(t_>=0)&(s_+t_<=1)
    def tryit(s2,t2,ok=True):
      q=a+s2[...,None]*e0+t2[...,None]*e1;dd=((q-p)**2).sum(-1);m_=(dd<best)&ok;best[m_]=dd[m_];S[m_]=s2[m_];Tt[m_]=t2[m_]
    tryit(s_,t_,ins);z=np.zeros_like(s_)
    tryit(np.clip(d20/d00,0,1),z);tryit(z,np.clip(d21/d11,0,1))
    u=np.clip(((d11-d01)*0+((v-e0)*(e1-e0)).sum(-1))/((e1-e0)**2).sum(-1),0,1);tryit(1-u,u)
    j=best.argmin(1);r_=np.arange(len(j));s3,t3=S[r_,j],Tt[r_,j];w=np.stack([1-s3-t3,s3,t3],1);ff=f[r_,j]
    out[on]=(V[F[ff]]*w[...,None]).sum(1);bf[on]=ff;bc[on]=w
  return out,bf,bc
def vnorm(V,F):
  n_=np.cross(V[F[:,1]]-V[F[:,0]],V[F[:,2]]-V[F[:,0]]);o=np.zeros_like(V)
  for i in range(3): np.add.at(o,F[:,i],n_)
  return o/(np.linalg.norm(o,axis=1,keepdims=True)+1e-12)
def lay(side):
  M=np.array([1 if side=='r' else -1,1,1.]);V,X,_,w=res['base'][:4]
  ids={nm:names.index(f'{nm}_{side}') for nm in PARTS}
  own=np.stack([(WW*(JJ==ids[p])).sum(1) for p in PARTS],1);tot=own.sum(1)
  on=np.where(tot>.02)[0];Pm=P*M;Q=Pm[on]-w
  # bones: where they were, where they go
  h=lambda a,b='head':np.array(sk[f'{a}_{side}'][b])*M-w
  new=Q*1.;acc=np.zeros_like(Q);O=own[on]
  k_=np.array([h(f'{f}_01') for f in FN]);
  for i,p in enumerate(PARTS):
    if p=='hand':
      # palm: knuckles carry it along, smoothly
      kn=X[1:,0]-k_[1:];dd=np.linalg.norm(Q[:,None]-k_[None,1:],axis=2);ww=1/(dd**2+.02**2);mv=(ww[...,None]*kn[None]).sum(1)/ww.sum(1,keepdims=True)
      long=k_[2]/np.linalg.norm(k_[2]);tt=np.clip((Q@long)/np.linalg.norm(k_[2]),0,1);y=Q+mv*tt[:,None]
    else:
      f,nr=p.rsplit('_0',1);nr=int(nr)-1;a=h(p);e=h(f'{f}_0{nr+2}') if nr<2 else h(p,'tail');A,E=X[FN.index(f)][nr],X[FN.index(f)][nr+1]
      u=(e-a)/np.linalg.norm(e-a);U=(E-A)/np.linalg.norm(E-A);Rm=np.eye(3)
      cr=np.cross(u,U);co=u@U;K_=np.array([[0,-cr[2],cr[1]],[cr[2],0,-cr[0]],[-cr[1],cr[0],0]]);Rm=np.eye(3)+K_+K_@K_/(1+co)
      s=np.linalg.norm(E-A)/np.linalg.norm(e-a);q=Q-a;al=q@u;y=(q+np.outer(al*(s-1),u))@Rm.T+A
    acc+=y*O[:,i:i+1]
  rest_=1-tot[on];new=acc+Q*rest_[:,None]
  # which finger a point is of
  O3=np.concatenate([O[:,:1]+rest_[:,None],np.stack([O[:,1+3*i:4+3*i].sum(1) for i in range(5)],1)],1);lab=O3.argmax(1)
  sf=seg[Fh]//10;touch=[(sf==k).any(1) for k in range(6)]
  allow=(lambda k:touch[k]|((k>0)&(touch[0]) if k==5 or k==1 else np.zeros(len(Fh),bool)),lab)
  idx=np.full(len(P),-1);idx[on]=range(len(on));F=idx[TRI];F=F[(F>=0).all(1)]
  if side=='l': F=F[:,::-1]
  e=np.concatenate([F[:,[0,1]],F[:,[1,2]],F[:,[2,0]]]);e=np.unique(np.sort(e,1),axis=0);nn=len(on)
  Ad=sp.coo_matrix((np.ones(len(e)*2),(np.r_[e[:,0],e[:,1]],np.r_[e[:,1],e[:,0]])),(nn,nn)).tocsr();L=sp.eye(nn)-sp.diags(1/np.maximum(np.asarray(Ad.sum(1)).ravel(),1))@Ad;LL=(L.T@L).tocsc()
  Vb=V;base=new.copy();cur=new.copy();nl=nail[on]
  for lam,it in((30,6),(6,6),(1.5,6),(.4,6),(.12,8)):
    for _ in range(it):
      c,bf,bc=closest_on(Vb,Fh,cur,allow);n1=vnorm(cur,F);n2=vnorm(Vb,Fh);nb=(n2[Fh[bf]]*bc[...,None]).sum(1)
      good=np.clip((n1*nb).sum(1),0,1)**2;edge=(cur@(X[2,0]/np.linalg.norm(X[2,0]))>.0)
      W_=good*edge*(1-.97*np.clip(nl*2,0,1))+1e-3*(~edge)
      # the wrist: stays where the arm wants it
      Aq=LL*lam+sp.diags(W_+1e-5);D=splu(Aq.tocsc()).solve((W_[:,None]*np.where(edge[:,None],c-base,0)));cur=base+D
  c,bf,bc=closest_on(Vb,Fh,cur,allow);dist=np.linalg.norm(c-cur,axis=1)
  t=(cur@X[2,0])/(X[2,0]@X[2,0]);bl=np.clip((t+.02)/.4,0,1);bl=bl*bl*(3-2*bl)
  print(side,'points',nn,'off the surface mm: median %.2f, 99%% %.2f'%(np.median(dist[(bl>.5)])*1000,np.percentile(dist[(bl>.5)&(nl<.1)],99)*1000))
  # weights of MHR at these places
  wm=wt[Fh[bf]]*bc[...,None];wm=wm.sum(1);mw=np.stack([wm[:,[J.index(x) for x in MJ[p]]].sum(1) for p in PARTS],1);mw/=mw.sum(1,keepdims=True)+1e-9
  shapes={}
  for nm in('broad',):
    V2=res[nm][0]; shapes[nm]=((V2[Fh[bf]]-Vb[Fh[bf]])*bc[...,None]).sum(1)
  return dict(on=on,old=Q,new=cur,blend=bl,w=mw,own=O,rest=rest_,X=X,F=F,wrist=w,M=M,shapes=shapes,ids=ids,nail=nl)
if __name__=='__main__':
  out={s:lay(s) for s in 'rl'};pickle.dump(out,open(WORK+'/lay.pkl','wb'))
