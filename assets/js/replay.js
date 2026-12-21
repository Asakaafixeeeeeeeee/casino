(() => {
  'use strict';
  function playback(schedule) {
  const {home, away, start, extra, pause, goals} = schedule || {};
  const valid = (n,max) => Number.isInteger(n) && n >= 0 && n <= max;
  if (![home,away].every(t => typeof t === 'string' && t.trim() && t.length <= 48) || home === away ||
      !valid(start,8640000000000000) || !valid(extra,60) || !valid(pause,60) ||
      !Array.isArray(goals) || goals.length > 50 || goals.some(g => !Array.isArray(g) ||
        !valid(g[0],90+extra) || !g[0] || !['home','away'].includes(g[1]))) return;
  const time = s => String(Math.floor(s/60)).padStart(2,'0') + ':' + String(s%60).padStart(2,'0');
  const end = (90+extra)*60;
  // Spread goals within their named minute and keep the entered order for ties.
  goals.sort((a,b) => a[0]-b[0]);
  const timeline = goals.map(([minute,team],i) => {
    const same = goals.filter(g => g[0] === minute);
    const second = Math.floor(60*(same.indexOf(goals[i])+1)/(same.length+1));
    return {minute,team,at:(minute-1)*60+second};
  });
  return () => {
    const elapsed = Math.floor((Date.now()-start)/1000);
    const resume = 2700+pause*60;
    const seconds = elapsed < 2700 ? elapsed : Math.max(2700,elapsed-pause*60);
    const clock = elapsed < 0 ? 'Kickoff: '+new Date(start).toLocaleString() :
      seconds >= end ? 'Full time' : elapsed >= 2700 && elapsed < resume ? 'Half time · '+time(resume-elapsed) :
      seconds >= 5400 ? '90+'+time(seconds-5400) : (elapsed < 2700 ? '1H ' : '2H ')+time(seconds);
    const played = timeline.filter(g => g.at <= seconds);
    return {clock,played,seconds,finished:seconds>=end};
  };
  }

  const board=document.getElementById('scriptedReplays');
  if(board){
    let last='',cards=[];
    window.showScriptedReplays=(schedules,visible)=>{
      const key=JSON.stringify(schedules);
      if(key!==last){
        last=key;cards=[];board.querySelector('div').replaceChildren();
        for(const s of schedules){
          const state=playback(s);
          if(!state)continue;
          const a=document.createElement('a'),score=document.createElement('b'),clock=document.createElement('small');
          a.href='replay.html#'+encodeURIComponent(JSON.stringify(s));
          a.append(clock,s.home,score,s.away);
          board.querySelector('div').append(a);
          cards.push(()=>{
            const {clock:stamp,played}=state();
            const home=played.filter(g=>g.team==='home').length;
            score.textContent=`${home} : ${played.length-home}`;
            clock.textContent='Scripted replay · '+stamp;
          });
        }
      }
      board.hidden=!visible||!cards.length;
      if(!board.hidden)cards.forEach(update=>update());
    };
    setInterval(()=>{if(!board.hidden)cards.forEach(update=>update());},1000);
    return;
  }
  let schedule;
  try { schedule = JSON.parse(decodeURIComponent(location.hash.slice(1))); } catch { return; }
  const state=playback(schedule);
  if(!state)return;
  const teams = schedule;
  const show = (id,text) => { document.getElementById(id).textContent = text; };
  show('home',teams.home); show('away',teams.away);
  document.querySelector('section').hidden = false;
  const list = document.querySelector('ol');
  let previous = -1;
  function render() {
    const {clock,played,seconds,finished}=state();
    show('clock',clock);
    if (played.length !== previous) {
      const scores = {home:0,away:0};
      list.replaceChildren();
      for (const g of played) {
        scores[g.team]++;
        const row = document.createElement('li');
        const stamp = document.createElement('b'), score = document.createElement('strong');
        stamp.textContent = (g.minute>90 ? '90+'+(g.minute-90) : g.minute)+"'";
        score.textContent = scores.home+' : '+scores.away;
        row.append(stamp,teams[g.team],score);
        list.prepend(row);
      }
      show('score',scores.home+' : '+scores.away);
      show('heading',played.length ? 'Goal timeline' : 'No goals yet');
      previous = played.length;
    }
    const last = played.at(-1);
    show('alert',last && seconds-last.at<8 && !finished ? 'Replay goal: '+teams[last.team] : '');
    if (!finished) setTimeout(render,1000);
  }
  render();
  window.addEventListener('hashchange',()=>location.reload());
})();
