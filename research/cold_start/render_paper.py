#!/usr/bin/env python3
"""Render the manuscript Markdown into a standalone draft PDF using ReportLab."""
import argparse
import html
import json
import re
from pathlib import Path
from reportlab.graphics.shapes import Drawing, Rect, String, Line
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, Preformatted, KeepTogether

HERE=Path(__file__).resolve().parent
FONTS=Path('/usr/share/fonts/truetype/dejavu')
for name,file in [('PaperSerif','DejaVuSerif.ttf'),('PaperSerifBold','DejaVuSerif-Bold.ttf'),('PaperSans','DejaVuSans.ttf'),('PaperSansBold','DejaVuSans-Bold.ttf'),('PaperMono','DejaVuSansMono.ttf')]:
    pdfmetrics.registerFont(TTFont(name,str(FONTS/file)))
pdfmetrics.registerFontFamily('PaperSerif',normal='PaperSerif',bold='PaperSerifBold')
pdfmetrics.registerFontFamily('PaperSans',normal='PaperSans',bold='PaperSansBold')
INK=colors.HexColor('#172138'); MUTED=colors.HexColor('#46556b'); TEAL=colors.HexColor('#087c74'); PALE=colors.HexColor('#eef6f6')
styles=getSampleStyleSheet()
styles.add(ParagraphStyle(name='PaperTitle',fontName='PaperSerifBold',fontSize=21,leading=28,alignment=TA_CENTER,textColor=INK,spaceAfter=13))
styles.add(ParagraphStyle(name='PaperBody',fontName='PaperSerif',fontSize=10.1,leading=14.5,textColor=INK,spaceAfter=8,allowWidows=0,allowOrphans=0))
styles.add(ParagraphStyle(name='PaperH2',fontName='PaperSansBold',fontSize=12,leading=17,textColor=TEAL,spaceBefore=14,spaceAfter=7,keepWithNext=1))
styles.add(ParagraphStyle(name='PaperMeta',fontName='PaperSans',fontSize=9.2,leading=13,alignment=TA_CENTER,textColor=MUTED,spaceAfter=8))
styles.add(ParagraphStyle(name='PaperCell',fontName='PaperSans',fontSize=8,leading=11,textColor=INK,spaceAfter=1))
styles.add(ParagraphStyle(name='PaperCellHead',fontName='PaperSansBold',fontSize=8.2,leading=11.1,textColor=colors.white,spaceAfter=1))
styles.add(ParagraphStyle(name='PaperCode',fontName='PaperMono',fontSize=8.7,leading=12.7,textColor=INK,backColor=PALE,borderPadding=9,spaceAfter=9))

def rich(s):
    s=html.escape(s)
    s=re.sub(r'\*\*(.+?)\*\*',r'<b>\1</b>',s)
    s=re.sub(r'`([^`]+)`',r'<font name="PaperMono" size="8.7">\1</font>',s)
    # Allow line breaks on URLs and hashes without losing their characters.
    s=re.sub(r'(https://[^\s<]+)',lambda m: '<link href="'+m.group(0)+'" color="#087c74">'+m.group(0).replace('/','/&#8203;')+'</link>',s)
    return s  # ReportLab supports clickable links and zero-width break points.

def table(rows,width):
    headers=rows[0]
    body=[[Paragraph(rich(v),styles['PaperCellHead' if i==0 else 'PaperCell']) for v in row] for i,row in enumerate(rows)]
    fractions=[.22,.33,.45] if len(headers)==3 else [.25,.23,.23,.29] if len(headers)==4 else [.24,.19,.20,.17,.20]
    t=Table(body,colWidths=[width*x for x in fractions],repeatRows=1,hAlign='LEFT')
    t.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,0),TEAL),('ROWBACKGROUNDS',(0,1),(-1,-1),[colors.white,PALE]),('VALIGN',(0,0),(-1,-1),'MIDDLE'),('LEFTPADDING',(0,0),(-1,-1),7),('RIGHTPADDING',(0,0),(-1,-1),7),('TOPPADDING',(0,0),(-1,-1),5),('BOTTOMPADDING',(0,0),(-1,-1),5),('LINEBELOW',(0,0),(-1,0),.5,TEAL),('LINEBELOW',(0,-1),(-1,-1),.4,colors.HexColor('#ccdddd'))]))
    return t

def chart(width):
    """Results chart generated directly from summary.json, not hard-coded values."""
    results=json.loads((HERE/'results/summary.json').read_text())['groups']
    data={(r['profile'],r['arm']):r for r in results}
    d=Drawing(width,207)
    d.add(Rect(0,0,width,207,fillColor=colors.HexColor('#f7fafc'),strokeColor=colors.HexColor('#dae5e9'),strokeWidth=.5))
    d.add(String(12,190,'Task milestones under injected faults',fontName='PaperSansBold',fontSize=11,fillColor=INK))
    d.add(String(12,176,'Median time from trial start (ms), n = 5 per architecture/profile',fontName='PaperSans',fontSize=8,fillColor=MUTED))
    bar_left=145
    bar_max=width-bar_left-57
    max_val=5500
    for y,profile,metric,label in [(149,'gateway_502','composer_ms','502 • composer'),(116,'gateway_502','mock_chat_ms','502 • mock reply'),(83,'connection_timeout','composer_ms','Timeout • composer'),(50,'connection_timeout','mock_chat_ms','Timeout • mock reply')]:
        d.add(String(12,y-7,label,fontName='PaperSans',fontSize=8.5,fillColor=INK))
        for i,(arm,colour) in enumerate([('cohosted',colors.HexColor('#7d8fa8')),('split',TEAL)]):
            value=data[(profile,arm)][metric]['median']
            length=bar_max*value/max_val
            bottom=y-12*i-4
            d.add(Rect(bar_left,bottom,length,8,fillColor=colour,strokeColor=None))
            d.add(String(bar_left+length+5,bottom+1,f'{value:,.0f}',fontName='PaperSans',fontSize=7.6,fillColor=INK))
    for x,arm,c in [(bar_left,'Co-hosted',colors.HexColor('#7d8fa8')),(bar_left+108,'Split',TEAL)]:
        d.add(Rect(x,10,10,9,fillColor=c,strokeColor=None))
        d.add(String(x+15,11,arm,fontName='PaperSans',fontSize=8,fillColor=MUTED))
    return d

def parse(width):
    lines=(HERE/'manuscript.md').read_text().splitlines()
    story=[]
    i=0
    while i<len(lines):
        line=lines[i]
        if not line.strip(): i+=1;continue
        if line.startswith('# '):
            story.append(Paragraph(rich(line[2:]),styles['PaperTitle']));i+=1;continue
        if line.startswith('## '):
            story.append(Paragraph(rich(line[3:]),styles['PaperH2']));i+=1;continue
        if line.startswith('```'):
            end=i+1
            while end<len(lines) and not lines[end].startswith('```'): end+=1
            story.append(Preformatted('\n'.join(lines[i+1:end]),styles['PaperCode']));i=end+1;continue
        if line.startswith('|'):
            rows=[]
            while i<len(lines) and lines[i].startswith('|'):
                vals=[c.strip() for c in lines[i].strip('|').split('|')]
                if not all(re.fullmatch(r':?-+:?',v or '') for v in vals): rows.append(vals)
                i+=1
            story.append(table(rows,width));story.append(Spacer(1,9))
            if len(rows[0])==5:
                story.append(KeepTogether([chart(width),Spacer(1,5),Paragraph('Figure 2. Earlier local composition does not imply earlier mock-response completion.',styles['PaperCell']),Spacer(1,9)]))
            continue
        end=i+1
        while end<len(lines) and lines[end].strip() and not lines[end].startswith(('#','|','```')):end+=1
        block=' '.join(x.strip() for x in lines[i:end])
        style=styles['PaperMeta'] if block.startswith('**Technical research draft') else styles['PaperBody']
        story.append(Paragraph(rich(block),style))
        i=end
    return story

def footer(canvas,doc):
    w,h=A4
    canvas.setStrokeColor(colors.HexColor('#d9e0e7'))
    canvas.line(48,42,w-48,42)
    canvas.setFont('PaperSans',8)
    canvas.setFillColor(MUTED)
    canvas.drawString(48,28,'RARE AI  /  TECHNICAL RESEARCH DRAFT  •  21 DEC 2026')
    canvas.drawRightString(w-48,28,str(doc.page))
    canvas.setTitle('Usable Before Ready — Rare AI research draft')
    canvas.setAuthor('Research draft — authorship to be confirmed')

def main():
    p=argparse.ArgumentParser()
    p.add_argument('--out',type=Path,required=True)
    args=p.parse_args()
    doc=SimpleDocTemplate(str(args.out),pagesize=A4,rightMargin=48,leftMargin=48,topMargin=42,bottomMargin=55)
    doc.build(parse(doc.width),onFirstPage=footer,onLaterPages=footer)

if __name__=='__main__': main()
