import { formatCitationByRules, getRuleWarnings } from "../services/citationRules.js";

const cases = [
  {
    label: "中文图书",
    input: "王名扬：《美国行政法》,中国法制出版社1995年版，第18页。",
    expected: "王名扬：《美国行政法》，中国法制出版社1995年版，第18页。",
  },
  {
    label: "中文期刊文章",
    input: "季卫东：《法律程序的意义——对中国法制建设的另一种思考》,载《中国社会科学》1993年第1期，第91页。",
    expected: "季卫东：《法律程序的意义——对中国法制建设的另一种思考》，载《中国社会科学》1993年第1期，第91页。",
  },
  {
    label: "无作者中文期刊文章补书名号",
    input: "生成式人工智能的知识产权法律因应与制度创新》，载《法制博览》2025年第32期，第130-132页。",
    expected: "《生成式人工智能的知识产权法律因应与制度创新》，载《法制博览》2025年第32期，第130-132页。",
    expectedDocType: "journal_article",
  },
  {
    label: "文集文章",
    input: "王保树：《股份有限公司机关构造中的董事和董事会》,载梁慧星主编：《民商法论丛》第1卷，法律出版社1994年版，第110页。",
    expected: "王保树：《股份有限公司机关构造中的董事和董事会》，载梁慧星主编：《民商法论丛》第1卷，法律出版社1994年版，第110页。",
  },
  {
    label: "网络文献",
    input: "梁秋坪、郝萍：《全国打击治理农村赌博工作现场会召开》,载人民网2024年10月12日，http://society.people.com.cn/n1/2024/1012/c1008-40337761.html。",
    expected: "梁秋坪、郝萍：《全国打击治理农村赌博工作现场会召开》，载人民网2024年10月12日，http://society.people.com.cn/n1/2024/1012/c1008-40337761.html。",
    expectedDocType: "web_article",
  },
  {
    label: "无作者网络文献",
    input: "法国最高行政法院网站，https://conseil-etat.fr/zh,2024 年10月8日访问。",
    expected: "法国最高行政法院网站，https://conseil-etat.fr/zh,2024年10月8日访问。",
  },
  {
    label: "微信公众号文章",
    input: "刘松山：《失信惩戒立法的三大问题》,载微信公众号“中国法律评论”2019年11月19日，https://mp.weixin.qq.com/s/example。",
    expected: "刘松山：《失信惩戒立法的三大问题》，载微信公众号“中国法律评论”2019年11月19日。",
  },
  {
    label: "学位论文",
    input: "李松锋：《游走在上帝与凯撒之间——美国宪法第一修正案中的政教关系研究》,中国政法大学2013年博士学位论文，第30页。",
    expected: "李松锋：《游走在上帝与凯撒之间——美国宪法第一修正案中的政教关系研究》，中国政法大学2013年博士学位论文，第30页。",
  },
  {
    label: "规范性文件文号",
    input: "《国务院关于在全国建立农村最低生活保障制度的通知》(国发[2007]19号),第四节。",
    expected: "《国务院关于在全国建立农村最低生活保障制度的通知》(国发〔2007〕19号)，第四节。",
  },
  {
    label: "修订法律文件",
    input: "《公司法》(2005年修订)第16条。",
    expected: "《公司法》(2005年修订)第16条。",
  },
  {
    label: "修正法律文件",
    input: "《公司法》(2013年修正)第36条。",
    expected: "《公司法》(2013年修正)第36条。",
  },
  {
    label: "法律文件草案",
    input: "《行政复议法(修订草案)》,2022年10月27日全国人大常委会第一次审议稿。",
    expected: "《行政复议法(修订草案)》，2022年10月27日全国人大常委会第一次审议稿。",
    expectedDocType: "official_document",
  },
  {
    label: "已废止规范性文件",
    input: "《最高人民法院、最高人民检察院关于依法严惩破坏计划生育犯罪活动的通知》(法发[1993]36号，已废止)。",
    expected: "《最高人民法院、最高人民检察院关于依法严惩破坏计划生育犯罪活动的通知》(法发〔1993〕36号，已废止)。",
  },
  {
    label: "会议决议",
    input: "《中共中央关于全面推进依法治国若干重大问题的决定》,2014年10月23日中国共产党第十八届中央委员会第四次全体会议通过。",
    expected: "《中共中央关于全面推进依法治国若干重大问题的决定》，2014年10月23日中国共产党第十八届中央委员会第四次全体会议通过。",
  },
  {
    label: "会议报告",
    input: "李克强：《政府工作报告》,2023年3月5日在第十四届全国人民代表大会第一次会议上。",
    expected: "李克强：《政府工作报告》，2023年3月5日在第十四届全国人民代表大会第一次会议上。",
    expectedDocType: "official_document",
  },
  {
    label: "会议报告带出处",
    input: "李克强：《政府工作报告》,2023年3月5日在第十四届全国人民代表大会第一次会议上，载《国务院公报》2023年 第 8 号。",
    expected: "李克强：《政府工作报告》，2023年3月5日在第十四届全国人民代表大会第一次会议上，载《国务院公报》2023年第8号。",
  },
  {
    label: "国家标准",
    input: "国家质量监督检验检疫总局、中国国家标准化管理委员会《信息与文献参考文献著录规则》,GB/T  7714—2015。",
    expected: "国家质量监督检验检疫总局、中国国家标准化管理委员会《信息与文献参考文献著录规则》，GB/T 7714—2015。",
  },
  {
    label: "白皮书带链接",
    input: "国务院新闻办公室：《新时代的中国网络法治建设》,2023年3月16日发布，https://www.gov.cn/zhengce/2023-03/16/content_5747005.htm。",
    expected: "国务院新闻办公室：《新时代的中国网络法治建设》，2023年3月16日发布，https://www.gov.cn/zhengce/2023-03/16/content_5747005.htm。",
    expectedDocType: "official_document",
  },
  {
    label: "白皮书带出版信息",
    input: "最高人民法院：《中国法院的司法改革(2013—2022)》,2023年2月21日发布，人民法院出版社2023年版。",
    expected: "最高人民法院：《中国法院的司法改革(2013—2022)》，2023年2月21日发布，人民法院出版社2023年版。",
  },
  {
    label: "规范性文件出处",
    input: "《司法部关于可否张贴判决书及应注意事项的批复》(1956年8月24日),载中华人民共和国司法部编：《中华人民共和国司法行政历史文件汇编(1950—1985)》,法律出版社1987年版，第655页。",
    expected:
      "《司法部关于可否张贴判决书及应注意事项的批复》(1956年8月24日)，载中华人民共和国司法部编：《中华人民共和国司法行政历史文件汇编(1950—1985)》，法律出版社1987年版，第655页。",
    expectedDocType: "official_document",
  },
  {
    label: "官方说明带职务和链接",
    input: "周强(最高人民法院院长):《关于〈中华人民共和国民事诉讼法(修正草案)〉的说明》,2022年12月27日在第十三届全国人大常委会第三十八次会议上，http://www.npc.gov.cn/c2/c30834/202309/t20230906_431582.html。",
    expected:
      "周强(最高人民法院院长)：《关于〈中华人民共和国民事诉讼法(修正草案)〉的说明》，2022年12月27日在第十三届全国人大常委会第三十八次会议上，http://www.npc.gov.cn/c2/c30834/202309/t20230906_431582.html。",
    expectedDocType: "official_document",
  },
  {
    label: "裁判文书顺序",
    input: "包郑照等诉苍南县人民政府强制拆除房屋案，浙江省高级人民法院民事判决书，(1988)浙法民上字7号。",
    expected: "包郑照等诉苍南县人民政府强制拆除房屋案，浙江省高级人民法院(1988)浙法民上字7号民事判决书。",
    expectedDocType: "judicial_case",
  },
  {
    label: "公报案例",
    input: "陆红霞诉南通市发展和改革委员会政府信息公开答复案，载《最高人民法院公报》2015年第11期。",
    expected: "陆红霞诉南通市发展和改革委员会政府信息公开答复案，载《最高人民法院公报》2015年第11期。",
  },
  {
    label: "案例库案例",
    input: "车某玲诉朱某芳相邻关系纠纷案，人民法院案例库 2024-18-2-053-001。",
    expected: "车某玲诉朱某芳相邻关系纠纷案，人民法院案例库2024-18-2-053-001。",
  },
  {
    label: "指导性案例",
    input: "荣宝英诉王阳、永诚财产保险股份有限公司江阴支公司机动车交通事故责任纠纷案，最高人民法院指导案例24号(2014年)。",
    expected: "荣宝英诉王阳、永诚财产保险股份有限公司江阴支公司机动车交通事故责任纠纷案，最高人民法院指导案例24号(2014年)。",
  },
  {
    label: "英文期刊文章",
    input: "Charles A.Reich,The New Property,73 Yale Law Journal 733,737-738(1964).",
    expected: "Charles A. Reich, *The New Property*, 73 Yale Law Journal 733, 737-738 (1964).",
  },
  {
    label: "英文GB/T期刊文章",
    input: "Shumailov I, Shumaylov Z, Zhao Y, et al. AI models collapse when trained on recursively generated data[J]. Nature, 2024, 631(8022): 755-759.",
    expected: "Shumailov I, Shumaylov Z, Zhao Y, et al., *AI models collapse when trained on recursively generated data*, Nature, 2024, 631(8022): 755-759.",
    expectedDocType: "english_article",
  },
  {
    label: "英文图书",
    input: "William P.Alford,To Steal a Book Is an Elegant Offense:Intellectual Property Law in Chinese Civilization,Stanford University Press,1995,p.98-99.",
    expected: "William P. Alford, *To Steal a Book Is an Elegant Offense:Intellectual Property Law in Chinese Civilization*, Stanford University Press, 1995, p.98-99.",
  },
  {
    label: "英美案例",
    input: "Chevron U.S.A.,Inc.v.Natural Resources Defense Council,Inc.,467 U.S.837(1984).",
    expected: "Chevron U.S.A., Inc. v. Natural Resources Defense Council, Inc., 467 U.S.837 (1984).",
  },
  {
    label: "日文图书",
    input: "我妻栄『新訂担保物権法(民法講義Ⅲ)』(有斐閣, 1971年)50頁。",
    expected: "我妻栄『新訂担保物権法(民法講義Ⅲ)』(有斐閣, 1971年)50頁。",
  },
  {
    label: "日文编著析出文章",
    input: "佐藤英明「一時所得の要件に関する覚書」金子宏ほか编『租税法と市場』(有斐閣,2014年)220頁。",
    expected: "佐藤英明「一時所得の要件に関する覚書」金子宏ほか编『租税法と市場』(有斐閣,2014年)220頁。",
    expectedDocType: "japanese_article",
  },
  {
    label: "知网GB/T中文期刊转法学引注手册",
    input: "[1]申卫星,刘云.法学研究新范式：计算法学的内涵、范畴与方法[J].法学研究,2020,42(05):3-23.",
    expected: "申卫星、刘云：《法学研究新范式：计算法学的内涵、范畴与方法》，载《法学研究》2020年第5期，第3-23页。",
    expectedDocType: "journal_article",
  },
  {
    label: "知网GB/T中文图书去出版地与译者规范",
    input: "① [德]卡尔·拉伦茨. 法学方法论[M]. 陈爱娥, 译. 北京: 商务印书馆, 2003: 25.",
    expected: "〔德〕卡尔·拉伦茨：《法学方法论》，陈爱娥译，商务印书馆2003年版，第25页。",
    expectedDocType: "book",
  },
  {
    label: "知网GB/T中文学位论文转法学引注手册",
    input: "李松锋. 游走在上帝与凯撒之间[D]. 北京: 中国政法大学博士学位论文, 2013: 30.",
    expected: "李松锋：《游走在上帝与凯撒之间》，中国政法大学2013年博士学位论文，第30页。",
    expectedDocType: "thesis",
  },
  {
    label: "知网GB/T报纸文章转法学引注手册",
    input: "张文显. 推进法治中国建设[N]. 人民日报, 2024-10-12(09).",
    expected: "张文显：《推进法治中国建设》，载《人民日报》2024年10月12日，第9版。",
    expectedDocType: "newspaper_article",
  },
  {
    label: "知网GB/T文集析出文献转法学引注手册",
    input: "王保树. 股份有限公司机关构造中的董事和董事会[C]//梁慧星. 民商法论丛: 第1卷. 北京: 法律出版社, 1994: 110.",
    expected: "王保树：《股份有限公司机关构造中的董事和董事会》，载梁慧星主编：《民商法论丛》第1卷，法律出版社1994年版，第110页。",
    expectedDocType: "collection_article",
  },
  {
    label: "英文单作者GB/T期刊转法学引注手册",
    input: "Reich C A. The New Property[J]. Yale Law Journal, 1964, 73: 733-787.",
    expected: "Reich C A, *The New Property*, Yale Law Journal, 1964, 73: 733-787.",
    expectedDocType: "english_article",
  },
  {
    label: "法学引注手册转GB/T 7714中文期刊",
    input: "申卫星、刘云：《法学研究新范式》，载《法学研究》2020年第5期，第3-23页。",
    style: "gb7714",
    expected: "申卫星, 刘云. 法学研究新范式[J]. 法学研究, 2020(5): 3-23.",
  },
  {
    label: "法学引注手册转中国社会科学英文期刊",
    input: "Charles A. Reich, The New Property, 73 Yale Law Journal 733, 737-738 (1964).",
    style: "social_science",
    expected: "Charles A. Reich, \"The New Property,\" *Yale Law Journal*, vol. 73, 1964, pp. 737-738.",
  },
  // --- 扩充回归测试集：覆盖各类法学引注与边界场景 ---
  {
    label: "中文译著国籍方括号转六角括号",
    input: "[美]罗纳德·德沃金：《认真对待权利》,信春鹰、吴玉章译,中国大百科全书出版社1998年版，第42页。",
    expected: "〔美〕罗纳德·德沃金：《认真对待权利》，信春鹰、吴玉章译，中国大百科全书出版社1998年版，第42页。",
    expectedDocType: "book",
  },
  {
    label: "中文译著圆括号国籍转六角括号",
    input: "(日)我妻荣：《新订债权总论》,王燚译,中国法制出版社2008年版，第15页。",
    expected: "〔日〕我妻荣：《新订债权总论》，王燚译，中国法制出版社2008年版，第15页。",
    expectedDocType: "book",
  },
  {
    label: "中文图书多版次标注",
    input: "王泽鉴：《民法总则》(第2版),北京大学出版社2009年版，第88页。",
    expected: "王泽鉴：《民法总则》(第2版)，北京大学出版社2009年版，第88页。",
    expectedDocType: "book",
  },
  {
    label: "中文图书参见前缀与国籍规范",
    input: "参见[德]迪特尔·梅迪库斯：《德国民法总论》,邵建东译,法律出版社2000年版，第120页。",
    expected: "参见〔德〕迪特尔·梅迪库斯：《德国民法总论》，邵建东译，法律出版社2000年版，第120页。",
    expectedDocType: "book",
  },
  {
    label: "中文图书剥离数字序号前缀",
    input: "12. 梁慧星：《民法总论》,法律出版社2017年版，第56页。",
    expected: "梁慧星：《民法总论》，法律出版社2017年版，第56页。",
    expectedDocType: "book",
  },
  {
    label: "中文图书剥离六角括号序号前缀",
    input: "〔3〕张明楷：《刑法学》,法律出版社2021年版，第210页。",
    expected: "张明楷：《刑法学》，法律出版社2021年版，第210页。",
    expectedDocType: "book",
  },
  {
    label: "知网GB/T中文图书含第二版",
    input: "王泽鉴. 民法总则[M]. 第2版. 北京: 北京大学出版社, 2009: 88.",
    expected: "王泽鉴：《民法总则》(第2版)，北京大学出版社2009年版，第88页。",
    expectedDocType: "book",
  },
  {
    label: "知网GB/T中文图书无页码",
    input: "苏力. 法治及其本土资源[M]. 北京: 中国政法大学出版社, 2004.",
    expected: "苏力：《法治及其本土资源》，中国政法大学出版社2004年版。",
    expectedDocType: "book",
  },
  {
    label: "知网GB/T网络首发期刊[J/OL]",
    input: "周汉华. 论平台治理的法治化路径[J/OL]. 中国法学, 2024(02): 15-34.",
    expected: "周汉华：《论平台治理的法治化路径》，载《中国法学》2024年第2期，第15-34页。",
    expectedDocType: "journal_article",
  },
  {
    label: "知网GB/T中文期刊无卷号带波浪页码",
    input: "[5]张翔. 宪法释义学：原理·技术·实践[J]. 法学研究, 2013(03): 12~28.",
    expected: "张翔：《宪法释义学：原理·技术·实践》，载《法学研究》2013年第3期，第12-28页。",
    expectedDocType: "journal_article",
  },
  {
    label: "中文期刊多作者空格与标点规范",
    input: "马长山：《智慧社会背景下的“第四代人权”及其保障》,载《中国法学》2019年 第 5 期，第 12 页。",
    expected: "马长山：《智慧社会背景下的“第四代人权”及其保障》，载《中国法学》2019年第5期，第12页。",
    expectedDocType: "journal_article",
  },
  {
    label: "中文集刊第x辑",
    input: "张维迎：《法律制度的信誉基础》,载《北大法律评论》第4卷第2辑，法律出版社2002年版，第1页。",
    expected: "张维迎：《法律制度的信誉基础》，载《北大法律评论》第4卷第2辑，法律出版社2002年版，第1页。",
    expectedDocType: "collection_article",
  },
  {
    label: "知网GB/T集刊析出[A]//第x辑",
    input: "应松年. 行政程序法立法构想[A]//姜明安. 行政法论丛: 第3辑. 北京: 法律出版社, 2000: 45.",
    expected: "应松年：《行政程序法立法构想》，载姜明安主编：《行政法论丛》第3辑，法律出版社2000年版，第45页。",
    expectedDocType: "collection_article",
  },
  {
    label: "中文报纸文章标准格式",
    input: "何海波：《判决书上网》,载《法制日报》2000年5月21日，第2版。",
    expected: "何海波：《判决书上网》，载《法制日报》2000年5月21日，第2版。",
    expectedDocType: "newspaper_article",
  },
  {
    label: "知网GB/T报纸文章字母版次",
    input: "王利明. 民法典的时代精神[N]. 光明日报, 2020-06-05(A02).",
    expected: "王利明：《民法典的时代精神》，载《光明日报》2020年6月5日，第A02版。",
    expectedDocType: "newspaper_article",
  },
  {
    label: "中文硕士学位论文",
    input: "陈某：《个人信息权私法保护研究》,北京大学2022年硕士学位论文，第18页。",
    expected: "陈某：《个人信息权私法保护研究》，北京大学2022年硕士学位论文，第18页。",
    expectedDocType: "thesis",
  },
  {
    label: "知网GB/T硕士学位论文",
    input: "林某. 算法解释权的法理基础[D]. 上海: 华东政法大学硕士学位论文, 2021: 42.",
    expected: "林某：《算法解释权的法理基础》，华东政法大学2021年硕士学位论文，第42页。",
    expectedDocType: "thesis",
  },
  {
    label: "会议论文标点规范",
    input: "陈瑞华：《刑事诉讼中的程序性制裁》,中国法学会刑事诉讼法学研究会年会论文，2018年10月15日于北京。",
    expected: "陈瑞华：《刑事诉讼中的程序性制裁》，中国法学会刑事诉讼法学研究会年会论文，2018年10月15日于北京。",
    expectedDocType: "conference_paper",
  },
  {
    label: "法律文件多级条款",
    input: "《中华人民共和国民法典》第1224条第1款第2项。",
    expected: "《中华人民共和国民法典》第1224条第1款第2项。",
    expectedDocType: "legal_document",
  },
  {
    label: "司法解释文号六角括号规范",
    input: "《最高人民法院关于审理利用信息网络侵害人身权益民事纠纷案件适用法律若干问题的规定》(法释[2014]11号),第12条。",
    expected: "《最高人民法院关于审理利用信息网络侵害人身权益民事纠纷案件适用法律若干问题的规定》(法释〔2014〕11号)，第12条。",
    expectedDocType: "official_document",
  },
  {
    label: "一般刑事判决书顺序校正",
    input: "张某盗窃案，北京市海淀区人民法院刑事判决书，(2023)京0108刑初120号。",
    expected: "张某盗窃案，北京市海淀区人民法院(2023)京0108刑初120号刑事判决书。",
    expectedDocType: "judicial_case",
  },
  {
    label: "一般行政裁定书顺序校正",
    input: "李某诉某市公安局行政处罚案，上海市第一中级人民法院行政裁定书，(2022)沪01行终88号。",
    expected: "李某诉某市公安局行政处罚案，上海市第一中级人民法院(2022)沪01行终88号行政裁定书。",
    expectedDocType: "judicial_case",
  },
  {
    label: "微信公众号去除带参数长链接",
    input: "车浩：《刑法教义学的本土化路径》,载微信公众号“法学学术前沿”2023年4月10日，https://mp.weixin.qq.com/s?__biz=MzA1&mid=12345。",
    expected: "车浩：《刑法教义学的本土化路径》，载微信公众号“法学学术前沿”2023年4月10日。",
    expectedDocType: "wechat_article",
  },
  {
    label: "网络文献保留URL内英文标点",
    input: "最高人民法院：《关于加强区块链司法应用的意见》,载中国法院网2022年5月25日，https://www.chinacourt.org/article/detail/2022/05/id/6712345.shtml。",
    expected: "最高人民法院：《关于加强区块链司法应用的意见》，载中国法院网2022年5月25日，https://www.chinacourt.org/article/detail/2022/05/id/6712345.shtml。",
    expectedDocType: "official_document",
  },
  {
    label: "英文期刊含卷期与单页定位",
    input: "Cass R. Sunstein, Incompletely Theorized Agreements, 108 Harvard Law Review 1733, 1735 (1995).",
    expected: "Cass R. Sunstein, *Incompletely Theorized Agreements*, 108 Harvard Law Review 1733, 1735 (1995).",
    expectedDocType: "english_article",
  },
  {
    label: "英文图书无页码",
    input: "H. L. A. Hart, The Concept of Law, Oxford University Press, 2012.",
    expected: "H. L. A. Hart, *The Concept of Law*, Oxford University Press, 2012.",
    expectedDocType: "english_book",
  },
  {
    label: "英文图书转GB/T 7714",
    input: "William P. Alford, To Steal a Book Is an Elegant Offense, Stanford University Press, 1995, p.98-99.",
    style: "gb7714",
    expected: "William P. Alford. To Steal a Book Is an Elegant Offense[M]. Stanford University Press, 1995: 98-99.",
    expectedDocType: "english_book",
  },
  {
    label: "英文期刊转GB/T 7714",
    input: "Charles A. Reich, The New Property, 73 Yale Law Journal 733, 737-738 (1964).",
    style: "gb7714",
    expected: "Charles A. Reich. The New Property[J]. Yale Law Journal, 1964, 73: 733-737-738.",
    expectedDocType: "english_article",
  },
  {
    label: "法学引注手册转GB/T 7714中文专著",
    input: "王名扬：《美国行政法》，中国法制出版社1995年版，第18页。",
    style: "gb7714",
    expected: "王名扬. 美国行政法[M]. 中国法制出版社, 1995: 18.",
    expectedDocType: "book",
  },
  {
    label: "法学引注手册转GB/T 7714中文译著",
    input: "〔德〕卡尔·拉伦茨：《法学方法论》，陈爱娥译，商务印书馆2003年版，第25页。",
    style: "gb7714",
    expected: "[德]卡尔·拉伦茨. 法学方法论[M]. 陈爱娥译. 商务印书馆, 2003: 25.",
    expectedDocType: "book",
  },
  {
    label: "法学引注手册转GB/T 7714学位论文",
    input: "李松锋：《游走在上帝与凯撒之间》，中国政法大学2013年博士学位论文，第30页。",
    style: "gb7714",
    expected: "李松锋. 游走在上帝与凯撒之间[D]. 中国政法大学, 2013: 30.",
    expectedDocType: "thesis",
  },
  {
    label: "法学引注手册转GB/T 7714报纸文章",
    input: "张文显：《推进法治中国建设》，载《人民日报》2024年10月12日，第9版。",
    style: "gb7714",
    expected: "张文显. 推进法治中国建设[N]. 人民日报, 2024-10-12(9).",
    expectedDocType: "newspaper_article",
  },
  {
    label: "法学引注手册转中国社会科学中文期刊",
    input: "季卫东：《法律程序的意义》，载《中国社会科学》1993年第1期，第91页。",
    style: "social_science",
    expected: "季卫东：《法律程序的意义》，载《中国社会科学》1993年第1期，第91页。",
    expectedDocType: "journal_article",
  },
];

const failures = [];

for (const testCase of cases) {
  const result = formatCitationByRules(testCase.input, testCase.style || "legal");
  if (result.text !== testCase.expected) {
    failures.push({
      label: testCase.label,
      expected: testCase.expected,
      actual: result.text,
    });
  }
  if (testCase.expectedDocType && result.docType !== testCase.expectedDocType) {
    failures.push({
      label: `${testCase.label} 文献类型`,
      expected: testCase.expectedDocType,
      actual: result.docType,
    });
  }
}

const rangeWarn = getRuleWarnings(
  "申卫星,刘云.法学研究新范式[J].法学研究,2020(05):3-23.",
  "申卫星、刘云：《法学研究新范式》，载《法学研究》2020年第5期，第3-23页。",
  "journal_article",
  "legal",
  "rules",
);
if (!rangeWarn.some((w) => w.includes("起止页码区间"))) {
  failures.push({ label: "起止页码预警", expected: "包含起止页码区间提示", actual: JSON.stringify(rangeWarn) });
}

if (failures.length) {
  console.error(`共 ${failures.length} 条样例未通过:`);
  for (const failure of failures) {
    console.error(`\n[${failure.label}]`);
    console.error(`expected: ${failure.expected}`);
    console.error(`actual  : ${failure.actual}`);
  }
  process.exit(1);
}

console.log(`全部 ${cases.length} 条样例通过。`);
