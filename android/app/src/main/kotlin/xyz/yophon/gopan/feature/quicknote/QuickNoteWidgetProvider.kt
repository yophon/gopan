package xyz.yophon.gopan.feature.quicknote

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.Context
import android.widget.RemoteViews
import xyz.yophon.gopan.R

/**
 * 桌面小组件「随手记」(doc/44):一条墨黑的胶囊,长得像输入框;点一下弹出随手记的小框([QuickNoteActivity]),
 * 写完发进传输助手。没有要刷新的内容,只在放上桌面时画一次。
 */
class QuickNoteWidgetProvider : AppWidgetProvider() {

    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        val views = RemoteViews(context.packageName, R.layout.widget_quick_note).apply {
            setOnClickPendingIntent(
                R.id.widget_quick_note,
                PendingIntent.getActivity(
                    context,
                    REQ_QUICK_NOTE,
                    QuickNoteActivity.intent(context),
                    PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
                ),
            )
        }
        ids.forEach { manager.updateAppWidget(it, views) }
    }

    private companion object {
        // 传输助手小组件用的是 7101–7103
        const val REQ_QUICK_NOTE = 7111
    }
}
