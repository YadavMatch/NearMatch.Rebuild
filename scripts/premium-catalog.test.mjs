// Run: node --test scripts/premium-catalog.test.mjs (Node 24+).
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
import { test } from 'node:test';
const raw=readFileSync(new URL('../src/lib/purchases.ts',import.meta.url),'utf8');
const code=stripTypeScriptTypes(raw.replace(/import\s+[^;]+?\s+from\s+['"][^'"]+['"];\n/g,''),{mode:'strip'}).replace(/\bexport\s+/g,'');
const plans=[['weekly','weekly','P1W',499],['monthly','monthly','P1M',999],['twomonth','two-month','P2M',1499]];
function packages(platform){
  return plans.map(([id,base,period,price])=>({product:{
    identifier:'nearmatch.premium.'+id+(platform==='android'?':'+base:''),
    subscriptionPeriod:period,price,currencyCode:'INR',priceString:'₹'+price,
    title:id,description:id}}));
}
function setup(platform, availablePackages){
  const Purchases={configure(){},isConfigured:async()=>true,logIn:async()=>{},getOfferings:async()=>({current:{availablePackages}})};
  return runInNewContext(code+'\nfetchPremiumPlans',{Platform:{OS:platform},Purchases,process:{env:{EXPO_PUBLIC_REVENUECAT_IOS_KEY:'fixture',EXPO_PUBLIC_REVENUECAT_ANDROID_KEY:'fixture'}}});
}
for(const platform of ['ios','android']){
  test(platform+' accepts exact three India plans with live price strings',async()=>{
    const result=await setup(platform,packages(platform))('member');
    assert.equal(JSON.stringify(result.map(p=>[p.label,p.priceString])),JSON.stringify([['1 Week','₹499'],['1 Month','₹999'],['2 Months','₹1499']]));
  });
  for(const [field,value] of [['currencyCode','USD'],['price',1500],['subscriptionPeriod','P3M']]){
    test(platform+' blocks catalog when a required plan has wrong '+field,async()=>{
      const p=packages(platform);p[2].product[field]=value;assert.equal((await setup(platform,p)('member')).length,0);
    });
  }
  test(platform+' rejects missing or duplicate plans',async()=>{
    const p=packages(platform);
    assert.equal((await setup(platform,p.slice(0,2))('member')).length,0);
    assert.equal((await setup(platform,[...p,p[2]])('member')).length,0);
  });
  test(platform+' excludes legacy quarterly products from new purchases',async()=>{
    const p=packages(platform);
    p.push({product:{identifier:'nearmatch.premium.quarterly',currencyCode:'INR',subscriptionPeriod:'P3M',price:1499}});
    assert.equal((await setup(platform,p)('member')).length,3);
  });
}
