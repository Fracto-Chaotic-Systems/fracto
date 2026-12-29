"""Step 3. The shapes of the hand, solved by touch: pads on the palm, thumb on the fingers, tip to tip, nothing in anything else.
Takes some 10 minutes. Prints how deep skin still lies in skin, and what gaps remain."""
from rest import *
if __name__=='__main__':
  res=pickle.load(open(WORK+'/rest.pkl','rb'))['base']
  o=pickle.load(open(WORK+'/lay.pkl','rb'))['r'];qr=res[2];Rg=res[4];idc=idn(0,0,0,0,0);sc=hd()
  t=lambda a:torch.tensor(np.asarray(a),dtype=torch.float)
  V0=t(o['new'])*100;X=t(o['X'])*100;Wt=t(o['w']);Fo=torch.tensor(o['F'].astype(np.int64));bl=t(o['blend'])
  lab=np.where(o['w'].max(1)>0,o['w'].argmax(1),0);fing=np.where(lab==0,0,(lab-1)//3+1);part=np.where(lab==0,0,(lab-1)%3+1);core=o['blend']>.5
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
  N0=nor(V0)
  with torch.no_grad():
    qq=qr.clone();qq[ix('index1_rz')]+=.3;D=skin(turns(qq))-V0;pal=D[torch.tensor(fing==2)].mean(0);pal/=pal.norm();print('palm way',pal,'normals out?',(N0[torch.tensor(o['nail']>.5)]@pal).mean())
  pads={}
  for f in range(5):
    qq=qr.clone();qq[ix(FN[f]+'3_rz')]+=.3
    with torch.no_grad(): dd=(skin(turns(qq))-V0)[torch.tensor((fing==f+1)&(part==3))].mean(0);dd/=dd.norm()
    ax=X[f,3]-X[f,2];tt=((V0-X[f,2])@ax/(ax@ax)).numpy();pads[f]=torch.tensor(np.where((fing==f+1)&(part==3)&((N0@dd).numpy()>.7)&(tt>.35)&(tt<.95))[0])
  print('pads',[len(x) for x in pads.values()])
  palm=torch.tensor(np.where((fing==0)&core&((N0@pal).numpy()>.4))[0]);fg=torch.tensor(fing);pt=torch.tensor(part);co=torch.tensor(core)
  same=(fg[:,None]==fg[None])|((fg[:,None]==0)&(pt[None]==1))|((fg[None]==0)&(pt[:,None]==1))|~co[None]|~co[:,None]
  def pen(v,N,free=0):  # free: how far, in cm, skin is to stay off other skin
    D=torch.cdist(v.detach(),v.detach()).masked_fill(same,99);d_,j=D.min(1);g=((v-v[j])*N[j]).sum(1);return torch.where((d_<1.3)&(g<free),free-g,torch.zeros_like(g))
  L=torch.tensor(lo[hp],dtype=torch.float);Hh=torch.tensor(hi[hp],dtype=torch.float);Hh=Hh.clone()
  for f in FN[1:]: Hh[ix(f+'2_rz')]=np.radians(108)
  fixed=[ix('thumb0_ry'),ix('thumb0_rz')]
  def solve(kind):
    best=None
    for seed in range(3):
      torch.manual_seed(seed);x=once(kind,seed)
      if best is None or x[0]<best[0]: best=x
    print('  taken',best[1],flush=True);return best[2:]
  def once(kind,seed,it=450):
    q0=qr.clone();w=torch.full((27,),.4)
    def S(n,deg,k=.8): q0[ix(n)]=np.radians(deg);w[ix(n)]=k
    curl={'fist':[1,2,3,4],'flat':[1,2,3,4],'point':[2,3,4]}.get(kind,[])
    for f in curl:
      n=FN[f];S(n+'1_rz',({1:70,2:74,3:74,4:70} if kind!='flat' else {1:74,2:80,3:80,4:76})[f]);S(n+'2_rz',102 if kind!='flat' else 108);S(n+'3_rz',55 if kind!='flat' else 14,.8 if kind!='flat' else 4.)
      S(n+'1_ry',0,.3);S(n+'1_rx',0,1.)
    if kind=='point':
      for a,g_ in(('1_rz',2),('2_rz',5),('3_rz',4)): S('index'+a,g_,4.)
      S('index1_ry',0,3.)
    if kind in('fist','point'): S('thumb2_rz',35,.3);S('thumb3_rz',40,.3);w[ix('thumb1_rx')]=w[ix('thumb1_ry')]=w[ix('thumb1_rz')]=.05
    if kind=='pinch':
      S('index1_rz',45,.3);S('index2_rz',48,.3);S('index3_rz',25,.6)
      for f,a in(('middle',28),('ring',20),('pinky',13)): S(f+'1_rz',a,3.);S(f+'2_rz',a+8,3.);S(f+'3_rz',14,3.)
      for f in FN[1:]: S(f+'1_ry',{'index':3,'middle':0,'ring':-3,'pinky':-9}[f],3.);S(f+'1_rx',0,3.)
      S('thumb2_rz',18,.3);S('thumb3_rz',18,.3);w[ix('thumb1_rx')]=w[ix('thumb1_ry')]=w[ix('thumb1_rz')]=.05
    q=(qr+(q0-qr)*.6+(torch.randn(27)*.12 if seed else 0)).clone().requires_grad_();opt=torch.optim.Adam([q],lr=.03);sch=torch.optim.lr_scheduler.CosineAnnealingLR(opt,it,.002)
    for i in range(it):
      opt.zero_grad();qf=q.clone();qf[fixed]=qr[fixed];v=skin(turns(qf));N=nor(v);p=pen(v,N,.15 if kind=='flat' else 0)
      E=(w*(q-q0)**2).sum()+6*(p**2).sum()*min(1,i/150+.05)+60*(torch.relu(L-q)**2+torch.relu(q-Hh)**2).sum()
      for f in curl:
        gap=torch.cdist(v[pads[f]],v[palm]).min(1)[0].topk(3,largest=False)[0];E=E+2.5*torch.relu(gap-(.25 if kind=='flat' else .05)).mean()**2
        if f+1 in curl: E=E+3*torch.relu(torch.cdist(v[(fg==f+1)&(pt==2)],v[(fg==f+2)&(pt==2)]).min()-.05)**2+3*torch.relu(torch.cdist(v[(fg==f+1)&(pt==3)],v[(fg==f+2)&(pt==3)]).min()-.05)**2
      for f in curl[:-1]:
        E=E+3*(q[ix(FN[f]+'1_rx')]-q[ix(FN[f+1]+'1_rx')])**2
      for a in('1_rz','2_rz','3_rz'):
        for f in curl[:-1]: E=E+8*(q[ix(FN[f]+a)]-q[ix(FN[f+1]+a)])**2
      T=v[pads[0]]
      if kind in('fist','point'):
        for f,k in(((1,3.),(2,3.)) if kind=='fist' else ((2,3.),)):
          B=(fg==f+1)&(pt==2);B=B&((N@pal)>.3);E=E+1.6*k*torch.relu(torch.cdist(T,v[B]).min(1)[0].topk(3,largest=False)[0]-.05).mean()**2
      if kind=='pinch':
        Y=v[pads[1]];E=E+5*torch.relu(torch.cdist(T,Y).topk(3,largest=False)[0].mean(1).min()-.05)**2+2*((T.mean(0)-Y.mean(0))**2).sum()+1.*(1+N[pads[0]].mean(0)@N[pads[1]].mean(0))
      E.backward();opt.step();sch.step()
    with torch.no_grad():
      qf=q.clone();qf[fixed]=qr[fixed];Q=turns(qf);v=skin(Q);p=pen(v,nor(v));gp=[round(torch.cdist(v[pads[f]],v[palm]).min().item()*10,1) for f in curl]
      msg=(kind+' E %.2f deepest %.1f mm, %d points over 1.5 mm'%(E.item(),p.max()*10,(p>.15).sum())+' pads to palm '+str(gp)+' thumb-index %.1f, thumb-middle2 %.1f, thumb-index2 %.1f '%tuple(torch.cdist(v[(fg==1)&(pt==3)],v[b_]).min()*10 for b_ in((fg==2)&(pt==3),(fg==3)&(pt==2),(fg==2)&(pt==2)))+str({f:np.degrees([q[ix(f+a)].item() for a in('1_rz','2_rz','3_rz')]).round().tolist() for f in FN}))
    return E.item(),msg,Q.numpy(),v.numpy()/100,qf
  out={k:solve(k)[:2] for k in('fist','pinch','point')}
  # "a", as it is spelled: the fingers laid flat on the palm, not clenched, and the thumb up beside them
  Q,v,qf=solve('flat')
  th=[ix(x) for x in('thumb1_rx','thumb1_ry','thumb1_rz','thumb2_rz','thumb3_rz')];best=None
  for seed in range(5):
    torch.manual_seed(seed);p0=torch.tensor([0.,0.,.1,.35,.15])+(torch.randn(5)*.25 if seed else 0);p_=p0.clone().requires_grad_();opt=torch.optim.Adam([p_],lr=.02)
    for i in range(500):
      opt.zero_grad();q=qf.clone().index_put((torch.tensor(th),),p_)
      Qn=turns(q);v=skin(Qn);N=nor(v);p=pen(v,N)
      t3=(fg==1)&(pt==3);side_=v[(fg==2)&(pt==2)]
      D=torch.cdist(v[t3],side_).min(1)[0].topk(10,largest=False)[0]
      w3=Qn[2]@(X[0,3]-X[0,2]);w3=w3/w3.norm();long_=X[2,0]/X[2,0].norm()
      up=(v[t3].mean(0)-side_.mean(0));face=up@pal
      E=6*(p**2).sum()+8*(torch.relu(D-.05)**2).mean()+2.5*(1-w3@long_)+2*face**2+.4*torch.relu(q[ix('thumb2_rz')]-.6)**2+60*(torch.relu(L-q)**2+torch.relu(q-Hh)**2)[th].sum()+.1*(p_**2).sum()
      E.backward();opt.step()
    with torch.no_grad(): msg='a E %.2f deepest %.1f mm, side by side %.1f mm, along the hand %.0f deg, before the finger %.1f mm'%(E.item(),p.max()*10,D.mean()*10,np.degrees(np.arccos((w3@long_).item())),face*10)
    print(msg,np.degrees(p_.detach().numpy()).round(),flush=True)
    if best is None or E.item()<best[0]: best=(E.item(),Qn.detach().numpy(),v.detach().numpy()/100)
  out['a']=best[1:];pickle.dump(out,open(WORK+'/poses.pkl','wb'))
