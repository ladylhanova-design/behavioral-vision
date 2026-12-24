"""Re-fit the temporal classifier from seven ordered, headerless MoveNet y,x,score files."""
import json, sys
from pathlib import Path
import numpy as np
import torch
from torch import nn

torch.manual_seed(42)
torch.set_num_threads(3)
root=Path(sys.argv[1])
arrays=[np.loadtxt(root/f'class_{i}.csv',delimiter=',',dtype=np.float32) for i in range(7)]
assert all(a.ndim==2 and a.shape[1]==51 and np.isfinite(a).all() for a in arrays)

def windows(parts):
    X,Y=[],[]
    for label,a in enumerate(parts):
        for j in range(0,len(a)-19,5):
            p=a[j:j+20].copy().reshape(20,17,3)
            xy=p[:,:,:2]
            s=np.linalg.norm(xy[:,5]-xy[:,6],axis=1).mean()+1e-6
            xy[:]=np.clip((xy-xy[:,11:13].mean(axis=1,keepdims=True))/s,-3,3)
            X.append(p.reshape(20,51))
            Y.append(label)
    return torch.tensor(np.array(X)),torch.tensor(Y)

class Net(nn.Module):
    def __init__(self):
        super().__init__()
        self.a=nn.LSTM(51,64,batch_first=True)
        self.b=nn.LSTM(64,32,batch_first=True)
        self.head=nn.Sequential(nn.Dropout(.3),nn.Linear(32,64),nn.ReLU(),nn.Linear(64,7))
    def forward(self,x):
        return self.head(self.b(self.a(x)[0])[0][:,-1])

def fit(parts):
    x,y=windows(parts)
    m=Net()
    optimizer=torch.optim.Adam(m.parameters())
    criterion=nn.CrossEntropyLoss(weight=1/torch.bincount(y).float())
    for epoch in range(30):
        for batch in torch.randperm(len(x)).split(32):
            optimizer.zero_grad()
            loss=criterion(m(x[batch]),y[batch])
            loss.backward()
            optimizer.step()
    print('Windows',len(x))
    return m.eval()

print('Rows',sum(map(len,arrays)))
cuts=[int(.75*len(a)) for a in arrays]
pilot=fit([a[:k] for a,k in zip(arrays,cuts)])
test,truth=windows([a[k:] for a,k in zip(arrays,cuts)])
with torch.no_grad():
    pred=pilot(test).argmax(1)
    print('Contiguous holdout (source video IDs unavailable):',int((pred==truth).sum()),'/',len(truth))
    print(torch.bincount(truth*7+pred,minlength=49).view(7,7))
model=fit(arrays)
out=Path('public/models')
out.mkdir(exist_ok=True,parents=True)
state={k:np.round(t.numpy().astype(float),7).tolist() for k,t in model.state_dict().items()}
(out/'action.json').write_text(json.dumps(state,separators=(',',':')))
