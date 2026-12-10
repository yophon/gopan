package xyz.yophon.gopan.feature.quicknote

import android.content.Context
import androidx.core.content.edit
import dagger.Binds
import dagger.Module
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import javax.inject.Inject
import javax.inject.Singleton

/**
 * 随手记的草稿(doc/44):写一个字存一次,关掉小框、没登录、发送失败都不丢。
 *
 * 草稿记着是谁写的([owner],写的时候没登录就是空)。登出时**不**清:登录过期、被吊销后重新登录的还是同一个人,
 * 写了一半的不能因此没了;换了别的账号登录,读的时候发现不是他写的才丢掉。
 */
interface QuickNoteDrafts {
    /** [currentUser] 是现在登录的账号 id(没登录为 null);草稿是别的账号写的就丢掉、返回空串 */
    fun load(currentUser: String?): String

    /** 空串 = 删掉草稿 */
    fun save(text: String, owner: String?)
}

@Singleton
class PrefsQuickNoteDrafts @Inject constructor(@ApplicationContext context: Context) : QuickNoteDrafts {

    private val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    override fun load(currentUser: String?): String {
        val text = prefs.getString(KEY_TEXT, null).orEmpty()
        val owner = prefs.getString(KEY_OWNER, null).orEmpty()
        if (!QuickNoteLogic.draftBelongsTo(owner, currentUser)) {
            save("", null)
            return ""
        }
        return text
    }

    override fun save(text: String, owner: String?) {
        prefs.edit {
            if (text.isEmpty()) {
                remove(KEY_TEXT)
                remove(KEY_OWNER)
            } else {
                putString(KEY_TEXT, text)
                // 没登录时写的不改掉已知的主人
                if (!owner.isNullOrEmpty()) putString(KEY_OWNER, owner)
            }
        }
    }

    private companion object {
        const val PREFS = "quick_note"
        const val KEY_TEXT = "draft"
        const val KEY_OWNER = "owner"
    }
}

@Module
@InstallIn(SingletonComponent::class)
abstract class QuickNoteModule {
    @Binds
    abstract fun bindDrafts(impl: PrefsQuickNoteDrafts): QuickNoteDrafts
}
