// Original test program in the observed DIL compiled format; no user conversation.
const program = {
    code: `DIL.render(__dil.jsx(()=>{
        const c=DIL.useConstants();
        const [b,setB]=DIL.useState(0.364,{key:"b"});
        const points=Array.from({length:91},(_,i)=>{const x=i*2;return (i?'L':'M')+(42+x*284/180).toFixed(2)+','+(149-23.75*((1+2*b*Math.sin(x*Math.PI/360))**2-1)).toFixed(2)}).join(' ');
        const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 340 186"><text x="42" y="19">'+c.title+'</text><path d="'+points+'" stroke="#2563eb" fill="none"/></svg>';
        return __dil.jsx("box",{border:true,padding:3,gap:2},
            __dil.jsx("text",null,c.title),
            __dil.jsx("row",{justify:"between"},__dil.jsx("label",null,"b·a₀"),__dil.jsx("text",null,b.toFixed(2))),
            __dil.jsx("slider",{min:0,max:0.7,step:0.001,value:b,onChange:setB}),
            __dil.jsx("svg",{content:svg}),__dil.jsx("caption",null,c.caption));
    },{key:"body:0"}));`,
    constants: { title: 'Hylleraas 关联因子的角度依赖', caption: '增大 b 会增强大电子间距构型的相对权重。' },
    appData: {},
};
const html = `<div data-turn-key="fixture"><div data-markdown-text-style="assistant-message"><div data-dil-response><div data-d-component="box"><p data-d-component="text">${program.constants.title}</p><label>b·a₀</label><p>0.52</p><div data-d-component="slider"><span role="slider" aria-valuenow="0.52" aria-valuemin="0" aria-valuemax="0.7"></span></div><img data-d-component="svg" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E"><span data-d-component="caption">${program.constants.caption}</span></div></div></div></div>`;
function installProgram(window, value = program) {
    const root = window.document.querySelector('[data-dil-response]');
    root.__reactFiber$fixture = { memoizedProps: {}, return: { memoizedProps: { compiled: value }, return: null } };
}
module.exports = { program, html, installProgram };

// A pure layout diagram: arrow icons, nested boxes and labels, no graph/controls.
const layoutProgram = {
    code: `DIL.render(__dil.jsx("box",{border:true,padding:3,gap:2},
        __dil.jsx("box",{align:"center"},__dil.jsx("text",null,"Whole system"),__dil.jsx("caption",null,"Coordinated input")),
        __dil.jsx("row",{justify:"center"},__dil.jsx("icon",{name:"arrow-down"})),
        __dil.jsx("box",{border:true,align:"center"},__dil.jsx("text",null,"Signal")),
        __dil.jsx("row",{justify:"center"},__dil.jsx("icon",{name:"arrow-down"})),
        __dil.jsx("box",{border:true,align:"center"},__dil.jsx("text",null,"Cell"))));`,
    constants: {}, appData: {},
};
const layoutHtml = `<div data-turn-key="layout"><div data-markdown-text-style="assistant-message"><div data-dil-response><p>Before</p><div data-d-component="box" data-d-has-border>
<div data-d-component="box"><p data-d-component="text">Whole system</p><span data-d-component="caption">Coordinated input</span></div>
<div data-d-component="row"><svg data-d-component="icon" viewBox="0 0 24 24"><path d="M12 5v14"/></svg></div>
<div data-d-component="box" data-d-has-border><p data-d-component="text">Signal</p></div>
<div data-d-component="row"><svg data-d-component="icon" viewBox="0 0 24 24"><path d="M12 5v14"/></svg></div>
<div data-d-component="box" data-d-has-border><p data-d-component="text">Cell</p></div>
</div><p>After</p></div></div></div>`;
module.exports.layoutProgram = layoutProgram;
module.exports.layoutHtml = layoutHtml;
