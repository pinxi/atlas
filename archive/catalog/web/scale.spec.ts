import { test, expect } from '@playwright/test'

test('load complete enterprise projection',async({page,request,browser})=>{
 test.setTimeout(180000)
 const url='http://web'
 const {postgres,graph,projectionSeconds}=await (await request.get(url+'/api/counts')).json()
 expect(graph).toEqual(postgres)
 expect(graph[0]).toBeGreaterThanOrEqual(30000)
 expect(graph[1]).toBeGreaterThanOrEqual(60000)
 console.log({graph,projectionSeconds,chromium:browser.version(),architecture:process.arch})
 page.on('pageerror',err=>console.error(err))
 await page.goto(url)
 const button=page.getByRole('button',{name:'Explorer',exact:true})
 await button.waitFor()
 let start=Date.now()
 await button.click()
 await page.getByRole('button',{name:'All entities',exact:true}).click()
 await expect(page.getByTestId('counts')).toHaveText(graph[0]+' nodes · '+graph[1]+' edges',{timeout:120000})
 const renderMS=Date.now()-start
 start=Date.now()
 await page.getByRole('button',{name:'Filters',exact:true}).click()
 await page.getByRole('searchbox',{name:'Find entity'}).fill('scale/00001')
 await expect(page.getByTestId('matches')).toContainText(/^1 result/)
 const searchMS=Date.now()-start
 start=Date.now()
 const impact=await (await request.get(url+'/api/impact?id=cloud/compute/variant/private-api@1.0.0')).json()
 expect(impact.paths).toHaveLength(200)
 expect(impact.truncated).toBeTruthy()
 console.log({renderMS,searchMS,impactMS:Date.now()-start})
})
