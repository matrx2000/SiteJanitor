"""Django's built-in admin site (/admin), for looking straight into the database."""

from django.contrib import admin

from .models import Api, Derived, Download, Result


@admin.register(Api)
class ApiAdmin(admin.ModelAdmin):
    list_display = ("name", "url", "schedule", "enabled", "last_ok_at", "last_error")
    list_filter = ("enabled", "paging", "download")
    search_fields = ("name", "url")
    readonly_fields = ("running", "last_run_at", "last_ok_at", "last_error", "created_at", "updated_at")


@admin.register(Result)
class ResultAdmin(admin.ModelAdmin):
    list_display = ("api", "fetched_at", "row_count", "pages")
    list_filter = ("api",)


@admin.register(Derived)
class DerivedAdmin(admin.ModelAdmin):
    list_display = ("name", "row_count", "note", "updated_at")
    search_fields = ("name", "note")


@admin.register(Download)
class DownloadAdmin(admin.ModelAdmin):
    list_display = ("api", "file_name", "status", "size", "updated_at")
    list_filter = ("api", "status")
    search_fields = ("url", "file_name")
