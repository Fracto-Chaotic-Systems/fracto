"""Step 3b. A hand around a handle: `grip`. Solved by touch like the others (`poses.py`): the fingers lie on a round handle, the thumb
closes over them from the other side, and nothing is in anything else. The handle is found along with the hand: where it lies in the palm
and how it slants. Writes the turns to poses.pkl and the handle to handles.pkl. Takes some 5 minutes.

    python grip.py [thickness of the handle in mm]"""
from rest import *
NAME='grip';R0_=float(sys.argv[1])/20 if len(sys.argv)>1 else 1.6
TAPER=.04  # how much thicker, for each cm toward the thumb: the handle of the torch
if __name__=='__main__':
  res=pickle.load(open(WORK+'/rest.pkl','rb'))['base']
  o=pickle.load(open(WORK+'/lay.pkl','rb'))['r'];qr=res[2];Rg=res[4];idc=idn(0,0,0,0,0);sc=hd()
  t=lambda a:torch.tensor(np.asarray(a),dtype=torch.float)
  V0=t(o['new'])*100;X=t(o['X'])*100;Wt=t(o['w']);Fo=torch.tensor(o['F'].astype(np.int64))
  lab=np.where(o['w'].max(1)>0,o['w'].argmax(1),0);fing=np.where(lab==0,0,(lab-1)//3+1);part=np.where(lab==0,0,(lab-1)%3+1);core=torch.tensor(o['blend']>.5)
  with torch.no_grad(): _,s0=run(idc,sc,qr)
  JI=[J.index(f'r_{f}{i}') for f in FN for i in(1,2,3)];R0=torch.stack([rq(s0[j,3:7]) for j in JI])
  def turns(q):
    _,s=run(idc,sc,q);return torch.stack([Rg@rq(s[j,3:7])@R0[k].T@Rg.T for k,j in enumerate(JI)])
  def skin(Q):
    out=V0*Wt[:,:1]
    for f in range(5):
      p=X[f,0]
      for i in range(3):
        k=3*f+i;out=out+((V0-X[f,i])@Q[k].T+p)*Wt[:,k+1:k+2];p=p+Q[k]@(X[f,i+1]-X[f,i])
    return out
  def nor(v):
    a,b_,c=v[Fo[:,0]],v[Fo[:,1]],v[Fo[:,2]];n_=torch.linalg.cross(b_-a,c-a,dim=1);O=torch.zeros_like(v)
    for i in range(3): O=O.index_add(0,Fo[:,i],n_)
    return O/(O.norm(dim=1,keepdim=True)+1e-9)
  N0=nor(V0);fg=torch.tensor(fing);pt=torch.tensor(part)
  with torch.no_grad():
    qq=qr.clone();qq[ix('index1_rz')]+=.3;D=skin(turns(qq))-V0;pal=D[fg==2].mean(0);pal/=pal.norm()
  long_=X[2,0]/X[2,0].norm();pal=pal-long_*(pal@long_);pal/=pal.norm();side=torch.linalg.cross(long_,pal);side=side*torch.sign(side@(X[1,0]-X[4,0]))
  print('thumb side is up',(side@X[0,2]).item()>0)
  # the pad of every part of every finger: the skin that comes first when that part bends
  pads={}
  for f in range(5):
    for i in(1,2,3):
      qq=qr.clone();qq[ix(FN[f]+f'{i}_rz')]+=.3
      with torch.no_grad(): dd=(skin(turns(qq))-V0)[(fg==f+1)&(pt==i)].mean(0);dd/=dd.norm()
      ax=X[f,i]-X[f,i-1];tt=(V0-X[f,i-1])@ax/(ax@ax);pads[f,i]=torch.nonzero((fg==f+1)&(pt==i)&((N0@dd)>.75)&(tt>.2)&(tt<.9))[:,0]
  palm=torch.nonzero((fg==0)&core&((N0@pal)>.5))[:,0]
  same=(fg[:,None]==fg[None])|((fg[:,None]==0)&(pt[None]==1))|((fg[None]==0)&(pt[:,None]==1))|~core[None]|~core[:,None]
  def pen(v,N):
    D=torch.cdist(v.detach(),v.detach()).masked_fill(same,99);d_,j=D.min(1);g=((v-v[j])*N[j]).sum(1);return torch.where((d_<1.3)&(g<0),-g,torch.zeros_like(g))
  L=t(lo[hp]);Hh=t(hi[hp]);fixed=[ix('thumb0_ry'),ix('thumb0_rz')]
  def out_of(v,c,a):  # how far skin is outside the handle
    a=a/a.norm();s=(v-c)@a;return (v-c-s[:,None]*a).norm(dim=1)-(R0_+TAPER*s)
  best=None
  for seed in range(4):
    torch.manual_seed(seed)
    q0=qr.clone();w=torch.full((27,),.15)
    for n,g in(('1_rz',52),('2_rz',62),('3_rz',38)):
      for f in FN[1:]: q0[ix(f+n)]=np.radians(g);w[ix(f+n)]=.1
    for f in FN[1:]: q0[ix(f+'1_ry')]=0;w[ix(f+'1_ry')]=1.;q0[ix(f+'1_rx')]=0;w[ix(f+'1_rx')]=1.
    q0[ix('thumb2_rz')]=np.radians(25);q0[ix('thumb3_rz')]=np.radians(30);w[ix('thumb1_rx')]=w[ix('thumb1_ry')]=w[ix('thumb1_rz')]=.05
    q=(qr+(q0-qr)*.7+(torch.randn(27)*.1 if seed else 0)).clone().requires_grad_()
    c=(long_*X[2,0].norm()*.86+pal*(R0_+2.6)).clone().requires_grad_();a=(side+.45*long_).clone().requires_grad_()
    opt=torch.optim.Adam([{'params':[q],'lr':.03},{'params':[c,a],'lr':.03}]);sch=torch.optim.lr_scheduler.CosineAnnealingLR(opt,700,.002)
    for i in range(700):
      opt.zero_grad();qf=q.clone();qf[fixed]=qr[fixed];v=skin(turns(qf));N=nor(v);p=pen(v,N);d=out_of(v,c,a);au=a/a.norm()
      E=(w*(q-q0)**2).sum()+14*(p**2).sum()*min(1,i/150+.05)+10*(torch.relu(-d[core]-.03)**2).sum()+60*(torch.relu(L-q)**2+torch.relu(q-Hh)**2).sum()
      for(f,j),k in pads.items():
        if len(k): E=E+(3. if j==3 else 1.5 if j==2 else .4)*torch.relu(d[k].topk(min(3,len(k)),largest=False)[0]).mean()**2
      E=E+3*torch.relu(d[palm].topk(12,largest=False)[0]).mean()**2
      # it slants across the palm, as a stick does that is held up: its upper end a little toward the fingertips
      E=E+4*(au@pal)**2+3*(au@long_-.45)**2+.2*(a.norm()-1)**2+.3*((c-X[2,0]*.9)@au)**2
      for g in('1_rz','2_rz','3_rz'):
        for f in(1,2,3): E=E+3*(q[ix(FN[f]+g)]-q[ix(FN[f+1]+g)])**2
      for f in(1,2,3): E=E+3*torch.relu(torch.cdist(v[(fg==f+1)&(pt==2)],v[(fg==f+2)&(pt==2)]).min()-.05)**2+3*torch.relu(torch.cdist(v[(fg==f+1)&(pt==3)],v[(fg==f+2)&(pt==3)]).min()-.05)**2
      # the thumb comes round from the other side, toward the middle finger
      T=v[pads[0,3]];E=E+.5*torch.relu(torch.cdist(T,v[(fg==3)&(pt==3)]).min()-.1)**2
      E.backward();opt.step();sch.step()
    with torch.no_grad():
      qf=q.clone();qf[fixed]=qr[fixed];Q=turns(qf);v=skin(Q);p=pen(v,nor(v));d=out_of(v,c,a);au=a/a.norm();c_=c-au*((c-X[2,0]*.9)@au)
      print(seed,'E %.2f'%E.item(),'skin in skin %.1f mm'%(p.max()*10),'in the handle %.1f mm'%(-d[core].min()*10),'pads off it',{FN[f]:[round(d[pads[f,j]].min().item()*10,1) if len(pads[f,j]) else None for j in(1,2,3)] for f in range(5)},'palm %.1f'%(d[palm].min()*10),'thumb to middle %.1f'%(torch.cdist(v[(fg==1)&(pt==3)],v[(fg==3)&(pt==3)]).min()*10),
            'slant',np.degrees(np.arcsin([(au@x).item() for x in(long_,pal)])).round(),{f:np.degrees([q[ix(f+x)].item() for x in('1_rz','2_rz','3_rz')]).round().tolist() for f in FN},flush=True)
    if best is None or E.item()<best[0]: best=(E.item(),Q.numpy(),v.numpy()/100,c_.numpy()/100,au.numpy())
  po=pickle.load(open(WORK+'/poses.pkl','rb'));po[NAME]=best[1:3];pickle.dump(po,open(WORK+'/poses.pkl','wb'))
  pickle.dump({NAME:{'at':best[3],'way':best[4],'radius':R0_/100}},open(WORK+'/handles.pkl','wb'));print('taken',best[0],best[3:])
