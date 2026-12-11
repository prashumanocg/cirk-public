from playwright.sync_api import sync_playwright
from pathlib import Path
import json,time
import sys
root=Path(__file__).resolve().parents[1]; screenshots=root/'docs/screenshots';screenshots.mkdir(exist_ok=True)
html=Path(sys.argv[1]).read_text(); errors=[]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox']);page=b.new_page(viewport={'width':1440,'height':900});page.on('pageerror',lambda e: errors.append(str(e)))
 # about:blank storage is prohibited; test-only in-memory storage. Actual frontend script is unchanged.
 page.evaluate('''() => {const m=new Map();Object.defineProperty(window,'localStorage',{value:{getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k),key:i=>[...m.keys()][i],get length(){return m.size;}}});}''')
 page.set_content(html,wait_until='domcontentloaded');page.wait_for_timeout(450)
 print('initial',page.title(),page.locator('#main').inner_text()[:120],errors)
 assert not errors;assert page.locator('#nav button').count()==4
 page.screenshot(path=str(screenshots/'v64-path.png'))
 page.evaluate("openLesson('L01');openSection('core')");page.wait_for_timeout(4000)
 # ensure completion after content bottom reached
 page.evaluate("document.getElementById('reading-boundary').scrollIntoView({block:'end'})");page.wait_for_timeout(450)
 assert page.evaluate("ui().read.L01.includes('core')");page.screenshot(path=str(screenshots/'v64-reading.png'))
 page.get_by_role('button',name='Bookmark',exact=True).click();assert page.evaluate("ui().bookmarks['L01:core']===true")
 page.get_by_role('button',name='Note',exact=True).click();page.locator('textarea[aria-label="Private study note"]').fill('Synthetic note: printf uses an explicit newline. <script>no execution</script>');assert page.evaluate("ui().notes['L01:core'].includes('<script>')");page.screenshot(path=str(screenshots/'v64-note.png'));page.get_by_role('button',name='Close',exact=True).click()
 page.get_by_role('button',name='Saved',exact=True).click();assert page.get_by_role('dialog').get_by_text('Hello, C',exact=False).count()>=1;page.screenshot(path=str(screenshots/'v64-bookmarks.png'));page.get_by_role('button',name='Close',exact=True).click()
 xp=page.evaluate('state.xp');page.get_by_role('button',name='Focus',exact=True).click();page.get_by_role('button',name='Enter focus mode',exact=True).click();page.get_by_role('button',name='Start / resume').click();page.wait_for_timeout(800);assert page.evaluate('focusTimer.end>0');page.get_by_role('button',name='Pause',exact=True).click();assert page.evaluate('focusTimer.end===0');page.screenshot(path=str(screenshots/'v64-focus.png'));page.get_by_role('button',name='Reset',exact=True).click();page.get_by_role('button',name='Hide',exact=True).click();assert page.evaluate('state.xp')==xp;assert page.locator('body.study-focus').count()==1;page.keyboard.press('Escape');assert page.locator('body.study-focus').count()==0
 page.evaluate("openSection('concept-check')");page.wait_for_timeout(100);opts=page.locator('input[name=answer]');n=opts.count();assert n>=2
 page.evaluate("document.querySelector('input[name=answer][value=\"math.h\"]').click()");page.get_by_role('button',name='Check answer').click();assert page.locator('.wrong-option').count()>0;page.screenshot(path=str(screenshots/'v64-incorrect.png'));page.evaluate("document.querySelector('input[name=answer][value=\"stdio.h\"]').click()");page.get_by_role('button',name='Check answer').click();assert page.locator('.correct-option').count()>0;page.screenshot(path=str(screenshots/'v64-correct.png'))
 page.evaluate("go('revision')");assert page.locator('.mastery-cell').count()==96;page.screenshot(path=str(screenshots/'v64-revision.png'));page.locator('.mastery-cell').first.click();assert page.locator('.assessment').count()==1
 page.evaluate("go('settings')");page.get_by_role('button',name='Keyboard shortcuts').click();page.screenshot(path=str(screenshots/'v64-shortcuts.png'));page.get_by_role('button',name='Close',exact=True).click();assert page.evaluate("cleanState(JSON.parse(JSON.stringify(state))).ui.notes['L01:core'].includes('<script>')");assert page.evaluate("!backupTreeSafe(JSON.parse('{\"__proto__\":{\"polluted\":true}}'))")
 for w in [1280,1100,390]:
  page.set_viewport_size({'width':w,'height':850});page.evaluate("go('learn')");page.wait_for_timeout(350);overflow=page.evaluate('document.documentElement.scrollWidth>innerWidth+2');print('viewport',w,'overflow',overflow);assert not overflow
 page.screenshot(path=str(screenshots/'v64-mobile.png'));assert not errors,errors
 print('PASS browser utilities, notes/bookmarks, reading, question feedback, revision, keyboard/focus, backup, three responsive widths; errors:',errors);b.close()
