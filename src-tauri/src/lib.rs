mod auth;
mod collaborators;
mod commands;
mod db;
mod internacao;
mod medical_records;
mod nursing;
mod patients;
mod pharmacy;
mod rh_ponto;

use auth::SessionStore;
use db::DbState;
use std::sync::Mutex;
use tauri::Manager;

/// Mostra o erro numa caixa de mensagem nativa do Windows, já que em release
/// (windows_subsystem = "windows") não existe console para stderr/panics —
/// sem isso, qualquer panic na inicialização vira um "pisca e fecha" silencioso.
#[cfg(windows)]
fn show_fatal_error(message: &str) {
  use std::ffi::OsStr;
  use std::iter::once;
  use std::os::windows::ffi::OsStrExt;
  use windows_sys::Win32::UI::WindowsAndMessaging::{MessageBoxW, MB_ICONERROR, MB_OK};

  let title: Vec<u16> = OsStr::new("ATRIUM - Erro ao iniciar")
    .encode_wide()
    .chain(once(0))
    .collect();
  let text: Vec<u16> = OsStr::new(message).encode_wide().chain(once(0)).collect();
  unsafe {
    MessageBoxW(std::ptr::null_mut(), text.as_ptr(), title.as_ptr(), MB_OK | MB_ICONERROR);
  }
}

#[cfg(not(windows))]
fn show_fatal_error(message: &str) {
  eprintln!("[ATRIUM] Erro fatal ao iniciar: {message}");
}

fn install_panic_hook() {
  std::panic::set_hook(Box::new(|info| {
    let message = match info.payload().downcast_ref::<&str>() {
      Some(s) => s.to_string(),
      None => match info.payload().downcast_ref::<String>() {
        Some(s) => s.clone(),
        None => "erro desconhecido".to_string(),
      },
    };
    let location = info
      .location()
      .map(|l| format!(" ({}:{})", l.file(), l.line()))
      .unwrap_or_default();
    show_fatal_error(&format!("{message}{location}"));
  }));
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  install_panic_hook();

  tauri::Builder::default()
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      let conn = match db::open_connection(app.handle()) {
        Ok(conn) => conn,
        Err(e) => {
          log::error!("[SISTEMA] Falha ao abrir banco de dados: {e}");
          show_fatal_error(&format!(
            "Não foi possível abrir o banco de dados:\n\n{e}"
          ));
          return Err(e.into());
        }
      };
      app.manage(DbState(Mutex::new(conn)));
      app.manage(SessionStore::new());
      Ok(())
    })
    .plugin(tauri_plugin_updater::Builder::new().build())
    .plugin(tauri_plugin_process::init())
    .invoke_handler(tauri::generate_handler![
      commands::login_user,
      commands::logout_user,
      commands::get_current_session,
      commands::verify_my_password,
      commands::get_clinica_dados,
      commands::save_clinica_dados,
      patients::get_patients,
      patients::get_all_patients,
      patients::get_patient_by_id,
      patients::find_patients_by_cpf,
      patients::add_patient,
      patients::edit_patient,
      patients::update_patient_status,
      collaborators::get_collaborators,
      collaborators::create_collaborator,
      collaborators::update_collaborator,
      medical_records::get_medical_profile,
      medical_records::update_medical_profile,
      medical_records::get_medical_records,
      medical_records::add_medical_record,
      medical_records::get_evolutions,
      medical_records::add_evolution,
      medical_records::get_evolution_addendums,
      medical_records::add_evolution_addendum,
      medical_records::get_archive_dossier,
      nursing::get_vitals,
      nursing::save_vitals,
      nursing::finalize_vitals,
      nursing::get_prescriptions,
      nursing::get_administrations,
      nursing::save_administration,
      nursing::get_enfermagem_badges,
      nursing::get_trichotomies,
      nursing::get_all_trichotomies,
      nursing::add_trichotomy,
      nursing::get_nursing_alerts,
      nursing::add_nursing_alert,
      nursing::resolve_nursing_alert,
      pharmacy::get_farm_produtos,
      pharmacy::farm_create_produto,
      pharmacy::get_farm_movimentacoes,
      pharmacy::farm_registrar_entrada,
      pharmacy::get_farm_demandas,
      pharmacy::resolve_farm_demanda,
      pharmacy::get_special_prescriptions,
      pharmacy::create_special_prescription,
      pharmacy::get_active_prescriptions,
      pharmacy::create_pharmacy_dispensation,
      pharmacy::get_pharmacy_dispensations,
      pharmacy::confirm_pharmacy_dispensation,
      pharmacy::get_pharmacy_requests,
      pharmacy::create_pharmacy_request,
      pharmacy::update_pharmacy_request,
      pharmacy::get_pharmacy_patient_report,
      rh_ponto::get_time_records,
      rh_ponto::save_time_record,
      rh_ponto::save_time_records_bulk,
      rh_ponto::close_month_ponto,
      rh_ponto::finalize_month_ponto,
      rh_ponto::delete_time_record,
      rh_ponto::get_ponto_justifications,
      rh_ponto::save_ponto_justification,
      rh_ponto::approve_ponto_justification,
      rh_ponto::delete_ponto_justification,
      rh_ponto::get_medical_certificates,
      rh_ponto::save_medical_certificate,
      rh_ponto::approve_medical_certificate,
      rh_ponto::delete_medical_certificate,
      rh_ponto::get_work_schedules,
      rh_ponto::create_work_schedule,
      rh_ponto::delete_work_schedule,
      internacao::get_leitos_livres,
      internacao::fin_list_convenios,
      internacao::save_photo,
      internacao::create_admissao_completa,
    ])
    .run(tauri::generate_context!())
    .expect("error while running tauri application");
}
