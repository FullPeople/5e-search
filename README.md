# 5E 全局搜索

> Owlbear Rodeo 插件 — 顶部右侧悬浮搜索框，5etools 全数据联想搜索（怪物/法术/物品/职业/种族/背景/法器/规则等），点击直达 5e.kiwee.top 对应页面

## 安装

OBR 房间 → 右上角 ⊕ → 粘贴下面的链接：

```
https://obr.dnd.center/5e-search/manifest.json
```

## 功能

- **顶部右侧浮动搜索框**（280×40）：始终可见，只占用屏幕一小条
- **类 5etools 全局搜索**：直接对着输入框打字，下拉显示前 50 条匹配
- **中英文都能搜**：「fireball」或「火球术」都能命中
- **键盘快捷**：`↑/↓` 选择，`Enter` 打开，`Esc` 清空
- **点击直达**：点条目 → 新 tab 打开 `5e.kiwee.top` 对应页面
- **本地缓存索引**：首次加载约 1 秒，之后 24 小时内打开瞬开

## 解决了什么痛点

之前在角色卡面板里嵌入 5etools 整站时，多个 iframe 各自加载一份完整 SPA，内存爆炸导致崩溃。

这个插件**只加载 5etools 的搜索索引文件**（约 3 MB JSON），自己渲染搜索结果，点击才在新 tab 打开 5etools 页面。**内存占用 < 10 MB**，跟 OBR 本体相比可以忽略。

## 数据来源

- 索引文件来自 [5e.kiwee.top/search/index.json](https://5e.kiwee.top/search/index.json)（5etools 中文镜像）
- 数据本身的版权归 Wizards of the Coast 与 5etools / kiwee.top 所有
- 本插件**不分发任何 5etools 数据**，只在客户端运行时拉取索引并渲染搜索结果

## 技术栈

- TypeScript + Vite
- @owlbear-rodeo/sdk v3.x

## 开发

```bash
npm install
npm run dev    # 启动 HTTPS 开发服务器
npm run build  # 构建生产版本
```

## 许可证

[PolyForm Noncommercial License 1.0.0](./LICENSE) —— 详见 LICENSE 文件。

**通俗说明**（仅供理解，以 LICENSE 全文为准）：

- ✅ **可以**：自由查看、修改、二次创作、非商用分发
- ✅ **必须**：保留 `Required Notice: Copyright (c) 2026 FullPeople` 这一行
- ❌ **不允许**：任何商业用途（售卖、盈利产品、收费部署等）
- ✅ 个人 / TRPG 团队 / 爱好者 / 学校 / 公益使用 **均允许**
- ✅ 非商用衍生品可以闭源、可重新分发

### 第三方资源声明

5etools 数据（5e.kiwee.top/search/index.json 等）不在本仓库分发，**也不属于本许可证范围**。如果你 fork 自行部署，请自行确认对所引用数据的合法使用权。

---

## 💖 支持作者

如果这些插件对你的跑团有帮助，欢迎来爱发电支持一下作者 —— 用于服务器续费和新插件开发 ♥

[![前往爱发电](https://img.shields.io/badge/%E7%88%B1%E5%8F%91%E7%94%B5-FullPeople-FF6B9D?style=for-the-badge&logo=heart&logoColor=white)](https://ifdian.net/a/fullpeople)

> 反馈或建议：[1763086701@qq.com](mailto:1763086701@qq.com)
