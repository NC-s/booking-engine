const {chromium}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME,args:['--disable-dev-shm-usage']});
 try{
 for(const [width,lang] of [[1320,'en'],[390,'zh-Hant'],[320,'en']]){
 const p=await browser.newPage({viewport:{width,height:890},reducedMotion:'reduce'});
 p.setDefaultTimeout(8000);
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 const fit=async()=>assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 await p.goto('file://'+path.resolve(process.argv[2]||'index.html')+'?lang='+lang+'#conflict');
 await fit();
 assert.equal(await p.locator('.ledger .accept').count(),1);
 
 await p.click('#replay');assert.match(await p.innerText('#receipt'),/Same receipt|收據相同/);
 await p.click('#queueLost');await fit();await p.click('#staffCancel');await p.click('#proceed');await fit();
 assert.equal(await p.locator('#pending time').count(),1);
 await p.click('#reviewHold');await p.click('#book');await p.waitForSelector('.success');await fit();
 await p.click('#showAudit');assert.match(await p.innerText('#auditPanel'),/Offered|輪候成功/);
 await p.click('#showSchema');await fit();await p.click('#showConflict');await p.click('#reset');await p.click('#proceed');await p.selectOption('#guests','8');await p.check('#inject');await p.click('#race');await fit();
 assert.equal(await p.locator('.ledger .undo').count(),1);assert.equal(await p.locator('.ledger .reject').count(),6);
 await p.click('#lang');await fit();assert.deepEqual(errors,[]);console.log('PASS',width,lang);
 await p.close();
 }
 }finally{await browser.close()}
})()
