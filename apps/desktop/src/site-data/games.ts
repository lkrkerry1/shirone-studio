import { definePlugin, type Context } from '@shirone-studio/kernel'
import '@shirone-studio/runtime'
import { categoryOptions, siteCollectionType } from './collection'

export const gamesType = siteCollectionType({
  id: 'games',
  label: '游戏',
  order: 42,
  async fields(context) {
    return [
      { key: 'name', label: '名称', type: 'string', required: true, group: '基础' },
      { key: 'id', label: 'ID', type: 'string', required: true, group: '基础' },
      { key: 'developer', label: '开发商', type: 'string', required: true, group: '基础' },
      { key: 'category', label: '分类', type: 'select', options: await categoryOptions(context, 'games', '游戏'), required: true, group: '基础' },
      {
        key: 'status', label: '游玩状态', type: 'select', required: true, group: '状态',
        options: [
          { value: 'playing', label: '游玩中' },
          { value: 'completed', label: '已完成' },
          { value: 'backlog', label: '待游玩' },
          { value: 'wishlist', label: '愿望单' },
        ],
      },
      { key: 'rating', label: '评分（0–5）', type: 'number', step: 0.5, group: '状态' },
      { key: 'hours', label: '游玩时长（小时）', type: 'number', step: 'any', group: '状态' },
      { key: 'featured', label: '特别推荐', type: 'boolean', group: '状态' },
      { key: 'description', label: '简评', type: 'text', required: true, group: '基础' },
      { key: 'cover', label: '封面路径或 URL', type: 'image', group: '内容关联' },
      { key: 'link', label: '相关链接', type: 'string', group: '内容关联' },
      { key: 'icon', label: '图标', type: 'icon', group: '内容关联' },
      { key: 'platform', label: '平台', type: 'string', group: '基础' },
      { key: 'year', label: '发行年份', type: 'string', group: '基础' },
      { key: 'tags', label: '标签', type: 'tags', group: '基础' },
    ]
  },
  validate(values, collection, index) {
    if (values.id !== undefined && collection.entries.some((entry, position) => position !== index && entry.id === values.id)) {
      throw new Error('游戏 ID 已存在。')
    }
    const { rating, hours } = values
    if (typeof rating === 'number' && (rating < 0 || rating > 5 || !Number.isInteger(rating * 2))) {
      throw new Error('游戏评分须为 0–5 分，支持 0.5 分步进。')
    }
    if (typeof hours === 'number' && hours < 0) throw new Error('游玩时长不能为负数。')
  },
})

export default definePlugin({
  name: 'content-games',
  inject: ['contentTypes', 'host', 'frontmatter'],
  apply(ctx: Context) {
    ctx.effect(() => ctx.contentTypes.register(gamesType))
  },
})
